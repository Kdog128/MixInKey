"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  DDJ_400_POSITION_QUERY,
  builtInMapping,
  describeBinding,
  emptyLearnedMapping,
  isCompleteMapping,
  learnFrom,
  loadLearnedMapping,
  parseMidi,
  readControl,
  saveLearnedMapping,
  type ControllerMapping,
} from "@/lib/midi/mapping";
import {
  applyEvent,
  initialSync,
  refresh,
  remapSync,
  restartSync,
  setNowPlaying,
  upNext,
  type PerformEvent,
  type SetInfo,
  type SyncState,
} from "@/lib/midi/sync";
import { listenToInput, listInputs, messageTime, sendSysex, watchPorts, webMidiSupported, type MidiPort } from "@/lib/midi/web-midi";

export type MidiStatus = "unsupported" | "idle" | "connecting" | "denied" | "ready";

const EVENT_LOG_SIZE = 50;

/**
 * Connects a MIDI controller and follows `set` from it. Perform mode and the
 * Set Planner's Live sync panel render what this returns. `onEvent` receives
 * every `PerformEvent` (controller or manual) for the `perform_events` log.
 */
const noSubscription = () => () => {};

export function useControllerSync(set: SetInfo, onEvent?: (event: PerformEvent) => void) {
  // The server can't know; assume support until the client says otherwise.
  const supported = useSyncExternalStore(noSubscription, webMidiSupported, () => true);
  const [connection, setConnection] = useState<Exclude<MidiStatus, "unsupported">>("idle");
  const status: MidiStatus = supported ? connection : "unsupported";
  const [inputs, setInputs] = useState<MidiPort[]>([]);
  const [inputId, setInputId] = useState<string | null>(null);
  const [learned, setLearned] = useState<ControllerMapping | null>(loadLearnedMapping);
  const [useLearned, setUseLearnedState] = useState(false);
  const [learning, setLearningState] = useState<number | null>(null);
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  const [sync, setSync] = useState<SyncState>(initialSync);
  const [events, setEvents] = useState<PerformEvent[]>([]);

  const accessRef = useRef<MIDIAccess | null>(null);
  const mountedRef = useRef(true);
  const stopWatchRef = useRef<(() => void) | null>(null);
  const syncRef = useRef(sync);
  const setRef = useRef(set);
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    setRef.current = set;
    onEventRef.current = onEvent;
  });
  // The MIDI listener reads these, so they change in the same tick as the click.
  const learnedRef = useRef(learned);
  const useLearnedRef = useRef(useLearned);
  const learningRef = useRef(learning);
  const setLearning = useCallback((index: number | null) => {
    learningRef.current = index;
    setLearningState(index);
  }, []);
  const setUseLearned = useCallback((value: boolean) => {
    useLearnedRef.current = value;
    setUseLearnedState(value);
  }, []);

  const input = inputs.find((port) => port.id === inputId) ?? null;
  const builtIn = input ? builtInMapping(input.name) : null;
  const mapping = useLearned || !builtIn ? learned : builtIn;

  const commit = useCallback((next: SyncState, emitted: PerformEvent[]) => {
    syncRef.current = next;
    setSync(next);
    if (emitted.length === 0) return;
    setEvents((log) => [...emitted.slice().reverse(), ...log].slice(0, EVENT_LOG_SIZE));
    emitted.forEach((event) => onEventRef.current?.(event));
  }, []);

  const connect = useCallback(async () => {
    if (!webMidiSupported()) return;
    setConnection("connecting");
    try {
      const access = await navigator.requestMIDIAccess();
      // Unmounted while the browser asked: don't attach anything that would outlive the panel.
      if (!mountedRef.current) return;
      accessRef.current = access;
      const refreshPorts = () => {
        const ports = listInputs(access);
        setInputs(ports);
        setInputId((current) =>
          current && ports.some((p) => p.id === current)
            ? current
            : (ports.find((p) => builtInMapping(p.name)) ?? ports[0])?.id ?? null
        );
      };
      stopWatchRef.current?.();
      stopWatchRef.current = watchPorts(access, refreshPorts);
      refreshPorts();
      setConnection("ready");
    } catch {
      setConnection("denied");
    }
  }, []);

  // One listener per input; learn state and mapping come from refs.
  useEffect(() => {
    const port = inputId ? accessRef.current?.inputs.get(inputId) : null;
    if (!port) return;
    const portName = port.name ?? "";
    const handle = (event: MIDIMessageEvent) => {
      const message = event.data ? parseMidi(event.data) : null;
      if (!message) return;
      setLastMessage(`${describeBinding(message)} = ${message.value}`);
      const learningIndex = learningRef.current;
      if (learningIndex != null) {
        const step = learnFrom(learnedRef.current ?? emptyLearnedMapping(portName), learningIndex, message);
        if (!step) return;
        learnedRef.current = step.mapping;
        saveLearnedMapping(step.mapping);
        setLearned(step.mapping);
        setLearning(step.next);
        return;
      }
      const builtInForPort = builtInMapping(portName);
      const active = useLearnedRef.current || !builtInForPort ? learnedRef.current : builtInForPort;
      const control = active ? readControl(active, message) : null;
      if (!control) return;
      const result = applyEvent(syncRef.current, control, messageTime(event), setRef.current);
      commit(result.sync, result.events);
    };
    return listenToInput(port, handle);
  }, [inputId, commit, setLearning]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopWatchRef.current?.();
      stopWatchRef.current = null;
    };
  }, []);

  // Re-read once a second so a deck that overran its track loses confidence.
  useEffect(() => {
    if (status !== "ready") return;
    const timer = window.setInterval(() => {
      const next = refresh(syncRef.current, Date.now(), setRef.current);
      if (next.reading.confidence !== syncRef.current.reading.confidence) commit(next, []);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status, commit]);

  const setNow = useCallback(
    (position: number) => {
      if (position < 0 || position >= setRef.current.length) return;
      const result = setNowPlaying(syncRef.current, position, Date.now());
      commit(result.sync, result.events);
    },
    [commit]
  );

  const readPositions = useCallback(async () => {
    if (!input || builtIn == null) return false;
    try {
      return await sendSysex(input.name, DDJ_400_POSITION_QUERY);
    } catch {
      return false;
    }
  }, [input, builtIn]);

  /** Starts the set again from track 1 (`restartSync`); the connection, mapping and faders stay. */
  const reset = useCallback(() => {
    const restarted = restartSync(syncRef.current);
    syncRef.current = restarted;
    setSync(restarted);
  }, []);

  /** Moves the decks' set positions with their tracks after the running order changed (`remapSync`). */
  const remap = useCallback((at: (position: number) => number | null) => {
    const moved = remapSync(syncRef.current, at);
    syncRef.current = moved;
    setSync(moved);
  }, []);

  return {
    status,
    connect,
    inputs,
    input,
    selectInput: setInputId,
    /** The mapping in use, or null when a learned one is needed and missing. */
    mapping,
    builtIn,
    useLearned,
    setUseLearned,
    mappingComplete: mapping != null && isCompleteMapping(mapping),
    learned,
    /** Index into `LEARN_CONTROLS` waiting for a press or move, or null. */
    learning,
    setLearning,
    lastMessage,
    readPositions: builtIn ? readPositions : null,
    sync,
    reset,
    remap,
    now: sync.now,
    next: upNext(sync, set),
    setNow,
    events,
  };
}

export type ControllerSync = ReturnType<typeof useControllerSync>;

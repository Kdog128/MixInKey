# Cache rounds

One section per round of `pnpm cache:build` (add → audit → test recs → adjust). The CLI appends the numbers (audit + panel); the **Notes** under each round are written by hand: what changed, best and worst picks, and what the next round changes.

**How to read the panel score.** 25 fixed seeds (`scripts/cache-builder/panel.json`, one is the Edge Of The World → Witch Doctor mashup pair). For each, What's Next (the real engine, 3 picks) and Bridge (the real path search, to a fixed seed whose key doesn't mix) run over the cache as it stands after the round. Each pick earns a point per rule — genre fits the seed, clean title, not the seed/pair or a song inside it, first track by its artist, key and BPM mix from the previous track — so a seed scores 0.6 × What's Next points/15 + 0.4 × Bridge (0 when no complete path). Panel = mean × 100. External answers (Deezer playlists, related artists, ReccoBeats searches) are recorded on first use and replayed, so a change in score comes from the cache. No `/recs-lab` golden set exists yet, so there is no golden-set score.

**Dry-run caveat.** Supabase credentials are missing, so rounds stage tracks locally (`scripts/cache-builder/.state/state.json`) instead of writing them, and the panel's "cache" is the staged set, not production's ~180 rows. Last.fm and Spotify are missing too, so the panel uses the keyless stand-ins (Deezer related artists and top tracks instead of Last.fm similar artists; no Last.fm similar tracks).

## Round 0 — 2026-12-10 (baseline, before any tracks)

Empty local cache: every pick comes from external sources, and no bridge between two incompatible seeds can complete (no intermediate tracks), so Bridge scores 0 except where the pair mixes directly.

### Panel: **39.8**

| Seed | What's Next | Bridge | Score |
| --- | --- | --- | --- |
| DON'T BELIEVE IT — John Summit, Absolutely | Esa Boca — John Summit, Dillon Nathaniel (126, 3B, playlists)<br>Think About Us — Sonny Fodera, D.O.D, Poppy Baskcomb (128, 3B, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | no path | 60 |
| Witch Doctor (Hot Since 82 Remix) / U Won’t C Me (Accapella) (Mixed) — John Summit | It Feels So Good — Matt Sassari, HUGEL, Sonique (128, 4A, lastfm_artist)<br>Think About Us — Sonny Fodera, D.O.D, Poppy Baskcomb (128, 3B, lastfm_artist)<br>Let Me Be In Your Arms — Sonny Fodera, Libianca (124, 6A, lastfm_artist) ✗ artist repeat, key/BPM | direct | 92 |
| Cola — CamelPhat, Elderbrook | Difficult to Love — Elderbrook (116, 4A, playlists)<br>48HRS — Disciples (120, 4B, playlists)<br>Piece Of Your Heart — MEDUZA, Goodboys (124.1, 3A, playlists) | no path | 60 |
| Losing It — FISHER | You Little Beauty — FISHER (124, 11A, playlists) | no path | 20 |
| Piece Of Your Heart — MEDUZA, Goodboys | Lose Control — MEDUZA, Becky Hill, Goodboys (123.9, 3A, playlists)<br>Juliet & Romeo — Martin Solveig, Roy Woods (122, 1B, playlists) | no path | 40 |
| Turn off the Lights — Chris Lake, Alexis Roberts | Elevate — Noizu (126, 10B, playlists) | no path | 20 |
| Where You Are — John Summit, HAYLA | When I Talk — deadmau5, Kaskade, Elderbrook, Kx5 (126, 9A, playlists)<br>I Can't Wait (feat. Poppy Baskcomb) — Tiësto, Solardo, Poppy Baskcomb (125, 7B, playlists)<br>Sparks — MEDUZA, DEL-30, Mali-Koa (124, 8A, playlists) | no path | 60 |
| Show Me Love - Extended Mix — Robin S | Finally — CeCe Peniston (120.1, 9B, playlists)<br>Ride on Time — Black Box (118.7, 8A, playlists)<br>Rhythm Is a Dancer — SNAP! (124.3, 8A, playlists) | no path | 60 |
| Hey Hey — Dennis Ferrer | Just Stay The Night — David Penn, Vintage Culture, Raphaella (125, 11B, lastfm_artist) | no path | 20 |
| Gecko (Overdrive) - Radio Edit — Oliver Heldens, Becky Hill, Oliver Heldens & Becky Hill | Be Right There — Diplo, Sleepy Tom, Sleepy Tom, Cameron Thomas Tatham (125, 9B, playlists) ✗ genre | no path | 16 |
| Music Sounds Better With You (Radio Edit) — Stardust | 100% Pure Love — Crystal Waters (120.2, 4B, playlists)<br>I Love It (feat. Charli XCX) — Icona Pop, Charli xcx, Charlie XCX (125.9, 4B, playlists)<br>Fancy Footwork — Chromeo (130, 4A, playlists) | no path | 60 |
| Flowers — MEZIAH, Sweet Female Attitude | Lost In The Feeling — MistaJam, Nu-La (128, 4A, lastfm_artist) | no path | 20 |
| Re-Rewind (The Crowd Say Bo Selecta) (feat. Craig David) - Radio Edit — Artful Dodger, Craig David, David Craig | Crazy Love — MJ Cole, Elisabeth Troy, Elizabeth Troy (132, 8A, playlists)<br>Ripgroove — Double 99 (128.1, 8B, playlists) | no path | 40 |
| B.O.T.A. (Baddest Of Them All) - Edit — Eliza Rose, Interplanetary Criminal | Meet Me In The Middle — LF SYSTEM (130, 8B, lastfm_artist)<br>Jump (Rushing Mix) — Soul Mass Transit System (140, 10A, lastfm_artist)<br>In My Head (feat. Shayan) — Paul Woolford, LF SYSTEM, Shayan (128, 6A, lastfm_artist) ✗ key/BPM | no path | 56 |
| Sweet Like Chocolate — Shanks & Bigfoot | — | no path | 0 |
| Gotta Get Thru This — Daniel Bedingfield | Insatiable — Darren Hayes (143.9, 5A, lastfm_artist)<br>Born to Try — Delta Goodrem (133.8, 4B, lastfm_artist) | no path | 40 |
| Jerusalema (feat. Nomcebo Zikode) - Edit — Master KG, Nomcebo Zikode | Tshinada (feat. Maxy & Makhadzi) — Master KG, Makhadzi, Maxy (125, 3B, playlists)<br>Di Boya Limpopo (feat. Zanda Zakuza & Makhadzi) — Master KG, Makhadzi, Zanda Zakuza (125, 4B, playlists) ✗ artist repeat<br>Ngwanaka (feat. Maxy) — Master KG, Maxy (124.9, 4A, playlists) ✗ artist repeat | no path | 52 |
| Mwaki — Zerb, Sofiya Nzau | Movin' To The Sun — HUGEL, Imael Angel, Ultra Naté (125, 4A, lastfm_artist) | no path | 20 |
| Drive (feat. Delilah Montagu) - Edit — Black Coffee, David Guetta, Delilah Montagu | Stuck In Your Love (feat. Azola) — Black Coffee, Azola (123, 9A, playlists)<br>Bloodline feat. Tomas Høffding — Kölsch, Tomas Høffding (123, 11A, playlists) | no path | 40 |
| Move — Adam Port, Stryv, Keinemusik, Orso, Malachiii | Yamore — MoBlack, Salif Keita, Benja (NL), Franc Fala, Cesária Evora (120, 12A, playlists)<br>Thandaza — &ME, Rampa, Adam Port, Alan Dixon, Keinemusik, Arabic Piano (123, 11A, playlists)<br>Jamaican (Bam Bam) — HUGEL, SOLTO (FR) (122, 11B, playlists) | no path | 60 |
| Water — Tyla | Ngozi — Crayon, Ayra Starr (114.7, 2B, playlists) | no path | 20 |
| Lady (Hear Me Tonight) - Radio Edit — Modjo | Make Luv — Room 5, Oliver Cheatham (125, 3B, playlists)<br>Ocean Drive — Duke Dumont (115, 1A, playlists) ✗ key/BPM | no path | 36 |
| Padam Padam — Kylie Minogue | Timebomb — Kylie Minogue, Matt Schwartz, Paul Harris (128, 8B, playlists)<br>Can't Get You out of My Head — Kylie Minogue (126, 8A, playlists) ✗ artist repeat<br>Padam Padam (ABSOLUTE. Padam All Weekend Remix Edit) — Kylie Minogue, ABSOLUTE. (138, 9B, playlists) ✗ artist repeat, key/BPM | no path | 48 |
| l0st the pl0t — Becky Hill | Crazy What Love Can Do — David Guetta, Becky Hill, Ella Henderson (122.9, 9A, playlists) ✗ key/BPM<br>Hurricane — Ofenbach, Ella Henderson (125.9, 7A, playlists)<br>Drinkin' — Joel Corry, MK, Rita Ora (125, 5A, playlists) | no path | 56 |
| Say Something — Sonny Fodera | — | no path | 0 |

## Round 1 — 2026-12-10 (dry-run: staged, not written)

Added **311** new tracks (house 193, melodic house 74, crowd 44), re-checked 0 existing rows. Calls: deezer 449, reccobeats 434, musicbrainz 165, acousticbrainz 75.

### Audit

- Rows: **311** (311 with BPM + key), high confidence **136 (43.7%)**, duplicate groups left: 0
- Staged by lane: house 193, melodic house 74, crowd 44
- Top genres: house 249, dance 106, electronic 101, deep house 78, electro house 75, melodic house 74, edm 68, dance-pop 54, techno 49, progressive house 46, melodic techno 45, dance pop 44, pop 28, electropop 21, electronica 19

BPM histogram:

| <100 | 100–104 | 105–109 | 110–114 | 115–119 | 120–124 | 125–129 | 130–134 | 135–139 | 140–144 | 145–149 | 150+ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 | 3 | 6 | 9 | 13 | 137 | 99 | 28 | 6 | 1 | 5 | 2 |

Camelot spread:

| 1A | 1B | 2A | 2B | 3A | 3B | 4A | 4B | 5A | 5B | 6A | 6B | 7A | 7B | 8A | 8B | 9A | 9B | 10A | 10B | 11A | 11B | 12A | 12B |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 7 | 14 | 8 | 14 | 16 | 26 | 19 | 11 | 12 | 3 | 13 | 5 | 5 | 8 | 19 | 16 | 15 | 13 | 19 | 16 | 20 | 14 | 10 | 8 |

Rejected candidates by reason (all rounds): mix_segment 350, live 115, non_release 88, mashup 43, too_short 41, duplicate 22, bpm_out_of_range 20, too_long 18, acapella 13, sped_up 10, skit 7, karaoke 5

### Panel: **75.3**

Best: Cola — CamelPhat, Elderbrook (100). Worst: Sweet Like Chocolate — Shanks & Bigfoot (32).

| Seed | What's Next | Bridge | Score |
| --- | --- | --- | --- |
| DON'T BELIEVE IT — John Summit, Absolutely | Esa Boca — John Summit, Dillon Nathaniel (126, 3B, playlists)<br>Think About Us — Sonny Fodera, D.O.D, Poppy Baskcomb (128, 3B, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | no path | 60 |
| Witch Doctor (Hot Since 82 Remix) / U Won’t C Me (Accapella) (Mixed) — John Summit | Thin Line — John Summit, Guz (125, 3A, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | direct | 80 |
| Cola — CamelPhat, Elderbrook | Difficult to Love — Elderbrook (116, 4A, playlists)<br>48HRS — Disciples (120, 4B, playlists)<br>Piece Of Your Heart — MEDUZA, Goodboys (124.1, 3A, playlists) | Needed You — CamelPhat, Vomee (125, 1A) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) | 100 |
| Losing It — FISHER | You Little Beauty — FISHER (124, 11A, playlists) | Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Needed You — CamelPhat, Vomee (125, 1A) → This Summer - JBAG Remix — RÜFÜS, JBAG (118, 2A) | 60 |
| Piece Of Your Heart — MEDUZA, Goodboys | Lose Control — MEDUZA, Becky Hill, Goodboys (123.9, 3A, playlists)<br>Juliet & Romeo — Martin Solveig, Roy Woods (122, 1B, playlists) | no path | 40 |
| Turn off the Lights — Chris Lake, Alexis Roberts | Elevate — Noizu (126, 10B, playlists) | Mélina — Bomel, 2TH, Teddy's (125, 10B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 60 |
| Where You Are — John Summit, HAYLA | When I Talk — deadmau5, Kaskade, Elderbrook, Kx5 (126, 9A, playlists)<br>I Can't Wait (feat. Poppy Baskcomb) — Tiësto, Solardo, Poppy Baskcomb (125, 7B, playlists)<br>Sparks — MEDUZA, DEL-30, Mali-Koa (124, 8A, playlists) | Feel So Close - Extended Mix — Calvin Harris (128, 9B) → Mélina — Bomel, 2TH, Teddy's (125, 10B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 100 |
| Show Me Love - Extended Mix — Robin S | Finally — CeCe Peniston (120.1, 9B, playlists)<br>Ride on Time — Black Box (118.7, 8A, playlists)<br>Rhythm Is a Dancer — SNAP! (124.3, 8A, playlists) | My Way — Calvin Harris (120, 9A) → Mélina — Bomel, 2TH, Teddy's (125, 10B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 100 |
| Hey Hey — Dennis Ferrer | Just Stay The Night — David Penn, Vintage Culture, Raphaella (125, 11B, lastfm_artist) | The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → Mélina — Bomel, 2TH, Teddy's (125, 10B) → Feel So Close - Extended Mix — Calvin Harris (128, 9B) | 60 |
| Gecko (Overdrive) - Radio Edit — Oliver Heldens, Becky Hill, Oliver Heldens & Becky Hill | Be Right There — Diplo, Sleepy Tom, Sleepy Tom, Cameron Thomas Tatham (125, 9B, playlists) ✗ genre<br>+1 (feat. Sam White) - Radio Edit — Martin Solveig, SAM WHITE (125, 10A, playlists) | SAY MY NAME — Bomel (120, 7B) → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 76 |
| Music Sounds Better With You (Radio Edit) — Stardust | 100% Pure Love — Crystal Waters (120.2, 4B, playlists)<br>I Love It (feat. Charli XCX) — Icona Pop, Charli xcx, Charlie XCX (125.9, 4B, playlists)<br>Fancy Footwork — Chromeo (130, 4A, playlists) | Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → SAY MY NAME — Bomel (120, 7B) → SOMEBODY TO LOVE — Bomel (125, 8A) ✗ artist repeat | 98 |
| Flowers — MEZIAH, Sweet Female Attitude | Lost In The Feeling — MistaJam, Nu-La (128, 4A, lastfm_artist)<br>Just One Last Time (feat. Taped Rai) — David Guetta, Alexander Ryberg, Taped Rai, Tom Liljegren (128, 5B, cache)<br>Hello — Martin Solveig, Dragonette (128, 5B, cache) | Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → One Last Call — Ben Böhmer, Felix Raphael (124, 7B) → SOMEBODY TO LOVE — Bomel (125, 8A) | 100 |
| Re-Rewind (The Crowd Say Bo Selecta) (feat. Craig David) - Radio Edit — Artful Dodger, Craig David, David Craig | Crazy Love — MJ Cole, Elisabeth Troy, Elizabeth Troy (132, 8A, playlists)<br>Ripgroove — Double 99 (128.1, 8B, playlists) | SOMEBODY TO LOVE — Bomel (125, 8A) ✗ genre → Higher — BLOND:ISH, Black Circle (127, 7B) ✗ genre | 72 |
| B.O.T.A. (Baddest Of Them All) - Edit — Eliza Rose, Interplanetary Criminal | Meet Me In The Middle — LF SYSTEM (130, 8B, lastfm_artist)<br>Jump (Rushing Mix) — Soul Mass Transit System (140, 10A, lastfm_artist)<br>In My Head (feat. Shayan) — Paul Woolford, LF SYSTEM, Shayan (128, 6A, lastfm_artist) ✗ key/BPM | The Fate of Ophelia - The Chainsmokers Remix — Taylor Swift, The Chainsmokers (132, 7B) → Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) | 96 |
| Sweet Like Chocolate — Shanks & Bigfoot | — | Dreamcast — Mind Against (124, 6A) ✗ genre → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) ✗ genre → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre | 32 |
| Gotta Get Thru This — Daniel Bedingfield | Insatiable — Darren Hayes (143.9, 5A, lastfm_artist)<br>Born to Try — Delta Goodrem (133.8, 4B, lastfm_artist)<br>Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A, cache) | Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre | 96 |
| Jerusalema (feat. Nomcebo Zikode) - Edit — Master KG, Nomcebo Zikode | Tshinada (feat. Maxy & Makhadzi) — Master KG, Makhadzi, Maxy (125, 3B, playlists)<br>Di Boya Limpopo (feat. Zanda Zakuza & Makhadzi) — Master KG, Makhadzi, Zanda Zakuza (125, 4B, playlists) ✗ artist repeat<br>Ngwanaka (feat. Maxy) — Master KG, Maxy (124.9, 4A, playlists) ✗ artist repeat | PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 92 |
| Mwaki — Zerb, Sofiya Nzau | Movin' To The Sun — HUGEL, Imael Angel, Ultra Naté (125, 4A, lastfm_artist) | SAY MY NAME — Bomel (120, 7B) → SOMEBODY TO LOVE — Bomel (125, 8A) ✗ artist repeat → My Way — Calvin Harris (120, 9A) | 57 |
| Drive (feat. Delilah Montagu) - Edit — Black Coffee, David Guetta, Delilah Montagu | Stuck In Your Love (feat. Azola) — Black Coffee, Azola (123, 9A, playlists)<br>Bloodline feat. Tomas Høffding — Kölsch, Tomas Høffding (123, 11A, playlists) | Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 80 |
| Move — Adam Port, Stryv, Keinemusik, Orso, Malachiii | Yamore — MoBlack, Salif Keita, Benja (NL), Franc Fala, Cesária Evora (120, 12A, playlists)<br>Thandaza — &ME, Rampa, Adam Port, Alan Dixon, Keinemusik, Arabic Piano (123, 11A, playlists)<br>Jamaican (Bam Bam) — HUGEL, SOLTO (FR) (122, 11B, playlists) | no path | 60 |
| Water — Tyla | Ngozi — Crayon, Ayra Starr (114.7, 2B, playlists) | Won't you love again — Bomel, Møme (124, 3B) ✗ genre → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) ✗ genre → una noche con hugel — HUGEL, Alleh, Yorghaki (122, 6A) ✗ genre, artist repeat | 50 |
| Lady (Hear Me Tonight) - Radio Edit — Modjo | Love Generation — Bob Sinclar, Gary Pine, Gary Nesta Pine, Bob Sinclar Feat. Gary Nesta Pine, Bob Sinclair (128, 3B, playlists)<br>Make Luv — Room 5, Oliver Cheatham (125, 3B, playlists)<br>Ocean Drive — Duke Dumont (115, 1A, playlists) ✗ key/BPM | Won't you love again — Bomel, Møme (124, 3B) → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) → una noche con hugel — HUGEL, Alleh, Yorghaki (122, 6A) ✗ artist repeat | 94 |
| Padam Padam — Kylie Minogue | Timebomb — Kylie Minogue, Matt Schwartz, Paul Harris (128, 8B, playlists)<br>Can't Get You out of My Head — Kylie Minogue (126, 8A, playlists) ✗ artist repeat<br>Padam Padam (ABSOLUTE. Padam All Weekend Remix Edit) — Kylie Minogue, ABSOLUTE. (138, 9B, playlists) ✗ artist repeat, key/BPM | una noche con hugel — HUGEL, Alleh, Yorghaki (122, 6A) ✗ genre → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 84 |
| l0st the pl0t — Becky Hill | Crazy What Love Can Do — David Guetta, Becky Hill, Ella Henderson (122.9, 9A, playlists) ✗ key/BPM<br>Hurricane — Ofenbach, Ella Henderson (125.9, 7A, playlists)<br>Drinkin' — Joel Corry, MK, Rita Ora (125, 5A, playlists) | Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 96 |
| Say Something — Sonny Fodera | — | SOMEBODY TO LOVE — Bomel (125, 8A) → SAY MY NAME — Bomel (120, 7B) ✗ artist repeat → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → Afterglow — Bob Moses, Kasablanca (121, 5A) | 38 |

### Notes (round 1)

- **What changed vs round 0:** 311 tracks staged from 54 artists (Deezer "house music" / "melodic house" playlists, then Deezer related artists). Panel **39.8 → 75.3**. Nearly all of the gain is Bridge: 21 of 25 seeds now get a complete path (round 0: only the pair, which mixes directly). What's Next changed little, because the engine reaches the cache pool last and most seeds already fill 3 picks from playlists.
- **Best:** Cola (100) — playlist picks from the same lane (Elderbrook, Disciples, MEDUZA) and a 3-hop bridge through CamelPhat → Ben Böhmer → Bomel, all house. **Worst:** Sweet Like Chocolate (32) — no What's Next pick at all, and the only bridge runs through house tracks (Mind Against, HUGEL), failing genre for a UKG seed. Also weak: Say Something (38, no picks for a 2026 release), Water (50: the amapiano seed bridges through four house tracks).
- **Audit:** 43.7 % high confidence. BPMs cluster at 120–129 (236 of 311), Camelot spread is even. Rejections are dominated by `mix_segment` (350: ReccoBeats catalogues are full of "- Mixed" DJ-mix cuts) and `live` (115). No duplicates left among staged rows.
- **Problems found:** (1) Lane balance: the round picked artists per bucket, so the "house music" playlist artists (most playlist appearances) took every core slot — 0 tech house, UK garage or Afro house tracks; that's why the UKG and amapiano seeds bridge through house. (2) Catalogues include features and sample credits (a hip-hop track crediting Earth, Wind & Fire). (3) Folded name matching made "$inna" match "Inna" (smoke test). (4) Essentia's `bgate` key agrees with ReccoBeats only 36 % of the time.
- **Ranking issues for the recs agent** (What's Next picks, not cache problems): Jerusalema → three Master KG tracks; Padam Padam → two more Kylie tracks including a remix of the seed itself (ABSOLUTE. remix, 138 BPM 9B from 128 BPM 7B); l0st the pl0t → Crazy What Love Can Do at 122.9 BPM from 135 (9 % gap, 7A → 9A). Posted on the recs agent's PR.
- **Next round:** per-lane quotas inside each bucket (so all nine lanes get their share), only the artist's own records (lead artist or remixer named in the title), exact artist-name matching, Essentia key profile `shaath` (41 % agreement with ReccoBeats on 294 round-1 tracks vs 36 % for `bgate`; `edma` 38 %), and re-check the 175 low-confidence rows with it. Related-artist suggestions now rank below artists seen in several genre playlists. Round size 400.

## Round 2 — 2026-12-10 (dry-run: staged, not written)

Added **420** new tracks (house 160, tech house 47, uk garage 52, afro house 48, disco 31, amapiano 30, bass house 30, crowd 16, melodic house 6), re-checked 0 existing rows. Calls: musicbrainz 219, acousticbrainz 77, reccobeats 456, deezer 606.

### Audit

- Rows: **731** (731 with BPM + key), high confidence **289 (39.5%)**, duplicate groups left: 0
- Staged by lane: house 353, melodic house 80, crowd 60, tech house 47, uk garage 52, afro house 48, disco 31, amapiano 30, bass house 30
- Top genres: house 434, dance 158, electronic 157, edm 117, electro house 91, melodic house 88, deep house 86, tech house 82, techno 65, progressive house 62, afro house 62, dance pop 60, dance-pop 58, uk garage 52, pop 46

BPM histogram:

| <100 | 100–104 | 105–109 | 110–114 | 115–119 | 120–124 | 125–129 | 130–134 | 135–139 | 140–144 | 145–149 | 150+ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 | 16 | 13 | 47 | 31 | 242 | 204 | 100 | 23 | 25 | 15 | 13 |

Camelot spread:

| 1A | 1B | 2A | 2B | 3A | 3B | 4A | 4B | 5A | 5B | 6A | 6B | 7A | 7B | 8A | 8B | 9A | 9B | 10A | 10B | 11A | 11B | 12A | 12B |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 17 | 34 | 13 | 21 | 39 | 69 | 46 | 27 | 29 | 5 | 28 | 12 | 11 | 13 | 39 | 45 | 37 | 33 | 55 | 33 | 47 | 31 | 35 | 12 |

Rejected candidates by reason (all rounds): mix_segment 547, live 136, non_release 99, mashup 65, too_short 53, bpm_out_of_range 42, duplicate 30, too_long 28, skit 20, acapella 17, sped_up 17, karaoke 7

### Panel: **79.1** (previous round 75.3, +3.8)

Best: Cola — CamelPhat, Elderbrook (100). Worst: Piece Of Your Heart — MEDUZA, Goodboys (36).

| Seed | What's Next | Bridge | Score |
| --- | --- | --- | --- |
| DON'T BELIEVE IT — John Summit, Absolutely | Esa Boca — John Summit, Dillon Nathaniel (126, 3B, playlists)<br>Think About Us — Sonny Fodera, D.O.D, Poppy Baskcomb (128, 3B, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | no path | 60 |
| Witch Doctor (Hot Since 82 Remix) / U Won’t C Me (Accapella) (Mixed) — John Summit | Thin Line — John Summit, Guz (125, 3A, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | direct | 80 |
| Cola — CamelPhat, Elderbrook | Difficult to Love — Elderbrook (116, 4A, playlists)<br>48HRS — Disciples (120, 4B, playlists)<br>Piece Of Your Heart — MEDUZA, Goodboys (124, 3A, playlists) | Needed You — CamelPhat, Vomee (125, 1A) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) | 100 |
| Losing It — FISHER | You Little Beauty — FISHER (124, 11A, playlists)<br>WTF (feat. Amber Van Day) — HUGEL, Amber Van Day (124, 10A, playlists) | Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Needed You — CamelPhat, Vomee (125, 1A) → This Summer - JBAG Remix — RÜFÜS, JBAG (118, 2A) | 80 |
| Piece Of Your Heart — MEDUZA, Goodboys | Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, playlists)<br>Juliet & Romeo — Martin Solveig, Roy Woods (122, 1B, playlists) ✗ key/BPM | no path | 36 |
| Turn off the Lights — Chris Lake, Alexis Roberts | Elevate — Noizu (126, 10B, playlists) | Mélina — Bomel, 2TH, Teddy's (125, 10B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 60 |
| Where You Are — John Summit, HAYLA | When I Talk — deadmau5, Kaskade, Elderbrook, Kx5 (126, 9A, playlists)<br>light years — John Summit, Inéz (138, 9A, playlists) ✗ key/BPM<br>I Can't Wait (feat. Poppy Baskcomb) — Tiësto, Solardo, Poppy Baskcomb (125, 7B, playlists) ✗ key/BPM | Feel So Close - Extended Mix — Calvin Harris (128, 9B) → Mélina — Bomel, 2TH, Teddy's (125, 10B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 92 |
| Show Me Love - Extended Mix — Robin S | Finally — CeCe Peniston (120.1, 9B, playlists)<br>Ride on Time — Black Box (118.7, 8A, playlists)<br>Rhythm Is a Dancer — SNAP! (124.3, 8A, playlists) | My Way — Calvin Harris (120, 9A) → Mélina — Bomel, 2TH, Teddy's (125, 10B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 100 |
| Hey Hey — Dennis Ferrer | Just Stay The Night — David Penn, Vintage Culture, Raphaella (125, 11B, lastfm_artist) | The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → Mélina — Bomel, 2TH, Teddy's (125, 10B) → Feel So Close - Extended Mix — Calvin Harris (128, 9B) | 60 |
| Gecko (Overdrive) - Radio Edit — Oliver Heldens, Becky Hill, Oliver Heldens & Becky Hill | Be Right There — Diplo, Sleepy Tom, Sleepy Tom, Cameron Thomas Tatham (125, 9B, playlists) ✗ genre<br>+1 (feat. Sam White) - Radio Edit — Martin Solveig, SAM WHITE (125, 10A, playlists) | SAY MY NAME — Bomel (120, 7B) → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 76 |
| Music Sounds Better With You (Radio Edit) — Stardust | 100% Pure Love — Crystal Waters (120.2, 4B, playlists)<br>I Love It (feat. Charli XCX) — Icona Pop, Charli xcx, Charlie XCX (125.9, 4B, playlists)<br>Fancy Footwork — Chromeo (130, 4A, playlists) | Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → SAY MY NAME — Bomel (120, 7B) → SOMEBODY TO LOVE — Bomel (125, 8A) ✗ artist repeat | 98 |
| Flowers — MEZIAH, Sweet Female Attitude | Lost In The Feeling — MistaJam, Nu-La (128, 4A, lastfm_artist)<br>Just One Last Time (feat. Taped Rai) — David Guetta, Alexander Ryberg, Taped Rai, Tom Liljegren (128, 5B, cache)<br>Arctic - Bushbaby Remix — Skepsis, Doktor, Bushbaby (140, 5B, cache) ✗ key/BPM | Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → One Last Call — Ben Böhmer, Felix Raphael (124, 7B) → SOMEBODY TO LOVE — Bomel (125, 8A) | 96 |
| Re-Rewind (The Crowd Say Bo Selecta) (feat. Craig David) - Radio Edit — Artful Dodger, Craig David, David Craig | Crazy Love — MJ Cole, Elisabeth Troy, Elizabeth Troy (132, 8A, playlists)<br>Ripgroove — Double 99 (128.1, 8B, playlists) | SOMEBODY TO LOVE — Bomel (125, 8A) ✗ genre → Higher — BLOND:ISH, Black Circle (127, 7B) ✗ genre | 72 |
| B.O.T.A. (Baddest Of Them All) - Edit — Eliza Rose, Interplanetary Criminal | Meet Me In The Middle — LF SYSTEM (130, 8B, lastfm_artist)<br>Jump (Rushing Mix) — Soul Mass Transit System (140, 10A, lastfm_artist)<br>In My Head (feat. Shayan) — Paul Woolford, LF SYSTEM, Shayan (128, 6A, lastfm_artist) ✗ key/BPM | The Fate of Ophelia - The Chainsmokers Remix — Taylor Swift, The Chainsmokers (132, 7B) → Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) | 96 |
| Sweet Like Chocolate — Shanks & Bigfoot | Pumpin Jumpin — Bushbaby (135, 8B, cache)<br>Had A Loose Tempa — Reek0, Bella Barbe (128, 6B, cache)<br>Remember — Oppidan (132, 8A, cache) | Dreamcast — Mind Against (124, 6A) ✗ genre → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) ✗ genre → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre | 92 |
| Gotta Get Thru This — Daniel Bedingfield | Insatiable — Darren Hayes (143.9, 5A, lastfm_artist)<br>Born to Try — Delta Goodrem (133.8, 4B, lastfm_artist)<br>Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A, cache) | Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre | 96 |
| Jerusalema (feat. Nomcebo Zikode) - Edit — Master KG, Nomcebo Zikode | Tshinada (feat. Maxy & Makhadzi) — Master KG, Makhadzi, Maxy (125, 3B, playlists)<br>Di Boya Limpopo (feat. Zanda Zakuza & Makhadzi) — Master KG, Makhadzi, Zanda Zakuza (125, 4B, playlists) ✗ artist repeat<br>Ngwanaka (feat. Maxy) — Master KG, Maxy (124.9, 4A, playlists) ✗ artist repeat | PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 92 |
| Mwaki — Zerb, Sofiya Nzau | Addicted — Zerb, The Chainsmokers, Ink (120, 4A, playlists)<br>Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, lastfm_artist)<br>Movin' To The Sun — HUGEL, Imael Angel, Ultra Naté (125, 4A, lastfm_artist) | SAY MY NAME — Bomel (120, 7B) → SOMEBODY TO LOVE — Bomel (125, 8A) ✗ artist repeat → My Way — Calvin Harris (120, 9A) | 97 |
| Drive (feat. Delilah Montagu) - Edit — Black Coffee, David Guetta, Delilah Montagu | Stuck In Your Love (feat. Azola) — Black Coffee, Azola (123, 9A, playlists)<br>Bloodline feat. Tomas Høffding — Kölsch, Tomas Høffding (123, 11A, playlists) | Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 80 |
| Move — Adam Port, Stryv, Keinemusik, Orso, Malachiii | Yamore — MoBlack, Salif Keita, Benja (NL), Franc Fala, Cesária Evora (120, 12A, playlists)<br>Thandaza — &ME, Rampa, Adam Port, Alan Dixon, Keinemusik, Arabic Piano (123, 11A, playlists)<br>Jamaican (Bam Bam) — HUGEL, SOLTO (FR) (122, 11B, playlists) | no path | 60 |
| Water — Tyla | Ngozi — Crayon, Ayra Starr (114.7, 2B, playlists) | Won't you love again — Bomel, Møme (124, 3B) ✗ genre → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) ✗ genre → una noche con hugel — HUGEL, Alleh, Yorghaki (122, 6A) ✗ genre, artist repeat | 50 |
| Lady (Hear Me Tonight) - Radio Edit — Modjo | Love Generation — Bob Sinclar, Gary Pine, Gary Nesta Pine, Bob Sinclar Feat. Gary Nesta Pine, Bob Sinclair (128, 3B, playlists)<br>Make Luv — Room 5, Oliver Cheatham (125, 3B, playlists)<br>Ocean Drive — Duke Dumont (115, 1A, playlists) ✗ key/BPM | Won't you love again — Bomel, Møme (124, 3B) → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) → una noche con hugel — HUGEL, Alleh, Yorghaki (122, 6A) ✗ artist repeat | 94 |
| Padam Padam — Kylie Minogue | Timebomb — Kylie Minogue, Matt Schwartz, Paul Harris (128, 8B, playlists)<br>Can't Get You out of My Head — Kylie Minogue (126, 8A, playlists) ✗ artist repeat<br>Padam Padam (ABSOLUTE. Padam All Weekend Remix Edit) — Kylie Minogue, ABSOLUTE. (138, 9B, playlists) ✗ artist repeat, key/BPM | una noche con hugel — HUGEL, Alleh, Yorghaki (122, 6A) ✗ genre → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 84 |
| l0st the pl0t — Becky Hill | Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, playlists) ✗ key/BPM<br>Crazy What Love Can Do — David Guetta, Becky Hill, Ella Henderson (122.9, 9A, playlists) ✗ key/BPM<br>Drinkin' — Joel Corry, MK, Rita Ora (125, 5A, playlists) ✗ key/BPM | Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 88 |
| Say Something — Sonny Fodera | — | SOMEBODY TO LOVE — Bomel (125, 8A) → SAY MY NAME — Bomel (120, 7B) ✗ artist repeat → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → Afterglow — Bob Moses, Kasablanca (121, 5A) | 38 |

### Notes (round 2)

- **What changed:** per-lane quotas worked — all nine lanes got tracks (tech house 47, UK garage 52, Afro house 48, amapiano 30, disco 31, bass house 30; house still leads at 160 because many artists pulled for other lanes are tagged plain "house" and get filed there). Own-records rule and exact name matching in. Essentia switched to `shaath`; the 175 low rows were re-checked and 16 rose to high.
- **Panel fix (re-scored):** three seeds could never get a bridge — their targets sat 6 steps around the wheel (DON'T BELIEVE IT 4B → Losing It 10B; Piece Of Your Heart 3A → 9A; Move 1A → 7B), which needs at least 5 intermediate tracks, and the path search stops at 4. Targets are now the next seed whose key clashes but is 2–4 steps away and within 10 % BPM (`assignBridgeTargets`). Re-scored on the same staged rows: **round 0: 39.8, round 1: 80.4, round 2: 84.2** (the 75.3 and 79.1 above are the old targets). From here on, scores use the new targets.
- **High confidence went down (43.7 % → 39.5 %)** as the new lanes came in. Essentia and ReccoBeats agree on BPM 94 % of the time but on key only 38 % — 27 % for tech house and UK garage, 10 % for bass house (bass-heavy records with little harmonic content). For 64 % of tracks the two are within one step or relative. Without a third key source (GetSongBPM, SoundNet), the high-confidence rate stays near 40 %.
- **Best:** Cola, Show Me Love (100). **Worst:** Piece Of Your Heart (36 → better after re-targeting), Say Something (38: a 2026 release with no What's Next picks; ReccoBeats doesn't have 2026 releases, so new tracks can't enter the cache without Spotify credentials), Water (50).
- **Ranking issue for the recs agent:** Bridge ignores genre: Water (amapiano) bridges through four HUGEL/Bomel house tracks although 30 amapiano tracks are now cached, and different seeds keep getting the same first-found nodes (Manitoumani, The Sun, Mélina). Posted with round 3's evidence.
- **Next round:** 400 more, same mix. Watch whether UKG/amapiano seeds start bridging inside their lane.

## Round 3 — 2026-12-10 (dry-run: staged, not written)

Added **409** new tracks (house 110, crowd 44, uk garage 55, afro house 46, tech house 43, melodic house 31, disco 27, amapiano 30, bass house 23), re-checked 0 existing rows. Calls: reccobeats 459, musicbrainz 185, deezer 582, acousticbrainz 44.

### Audit

- Rows: **1140** (1140 with BPM + key), high confidence **418 (36.7%)**, duplicate groups left: 0
- Staged by lane: house 463, melodic house 111, crowd 104, tech house 90, uk garage 107, afro house 94, disco 58, amapiano 60, bass house 53
- Top genres: house 590, electronic 230, dance 210, edm 154, tech house 149, deep house 120, melodic house 119, electro house 109, afro house 108, uk garage 107, dance pop 104, techno 72, pop 70, progressive house 68, dance-pop 66

BPM histogram:

| <100 | 100–104 | 105–109 | 110–114 | 115–119 | 120–124 | 125–129 | 130–134 | 135–139 | 140–144 | 145–149 | 150+ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | 22 | 21 | 89 | 53 | 351 | 302 | 162 | 42 | 49 | 26 | 18 |

Camelot spread:

| 1A | 1B | 2A | 2B | 3A | 3B | 4A | 4B | 5A | 5B | 6A | 6B | 7A | 7B | 8A | 8B | 9A | 9B | 10A | 10B | 11A | 11B | 12A | 12B |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 32 | 46 | 17 | 39 | 64 | 113 | 66 | 46 | 34 | 12 | 49 | 23 | 19 | 21 | 62 | 69 | 58 | 57 | 79 | 61 | 60 | 48 | 48 | 17 |

Rejected candidates by reason (all rounds): mix_segment 715, live 145, non_release 113, too_short 101, mashup 91, bpm_out_of_range 78, duplicate 37, too_long 35, skit 34, sped_up 24, acapella 22, karaoke 10

### Panel: **84.2** (previous round 84.2, +0)

Best: DON'T BELIEVE IT — John Summit, Absolutely (100). Worst: Say Something — Sonny Fodera (40).

| Seed | What's Next | Bridge | Score |
| --- | --- | --- | --- |
| DON'T BELIEVE IT — John Summit, Absolutely | Esa Boca — John Summit, Dillon Nathaniel (126, 3B, playlists)<br>Think About Us — Sonny Fodera, D.O.D, Poppy Baskcomb (128, 3B, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | Won't you love again — Bomel, Møme (124, 3B) → Cola — CamelPhat, Elderbrook (122, 2B) | 100 |
| Witch Doctor (Hot Since 82 Remix) / U Won’t C Me (Accapella) (Mixed) — John Summit | Thin Line — John Summit, Guz (125, 3A, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | direct | 80 |
| Cola — CamelPhat, Elderbrook | Difficult to Love — Elderbrook (116, 4A, playlists)<br>48HRS — Disciples (120, 4B, playlists)<br>Piece Of Your Heart — MEDUZA, Goodboys (124, 3A, playlists) | Needed You — CamelPhat, Vomee (125, 1A) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) | 100 |
| Losing It — FISHER | You Little Beauty — FISHER (124, 11A, playlists)<br>WTF (feat. Amber Van Day) — HUGEL, Amber Van Day (124, 10A, playlists) | Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 80 |
| Piece Of Your Heart — MEDUZA, Goodboys | Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, playlists)<br>Juliet & Romeo — Martin Solveig, Roy Woods (122, 1B, playlists) ✗ key/BPM | PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 76 |
| Turn off the Lights — Chris Lake, Alexis Roberts | Elevate — Noizu (126, 10B, playlists) | SOMEBODY TO LOVE — Bomel (125, 8A) → Higher — BLOND:ISH, Black Circle (127, 7B) | 60 |
| Where You Are — John Summit, HAYLA | When I Talk — deadmau5, Kaskade, Elderbrook, Kx5 (126, 9A, playlists)<br>light years — John Summit, Inéz (138, 9A, playlists) ✗ key/BPM<br>I Can't Wait (feat. Poppy Baskcomb) — Tiësto, Solardo, Poppy Baskcomb (125, 7B, playlists) ✗ key/BPM | SAY MY NAME — Bomel (120, 7B) → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 92 |
| Show Me Love - Extended Mix — Robin S | Finally — CeCe Peniston (120.1, 9B, playlists)<br>Ride on Time — Black Box (118.7, 8A, playlists)<br>Rhythm Is a Dancer — SNAP! (124.3, 8A, playlists) | SAY MY NAME — Bomel (120, 7B) → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 100 |
| Hey Hey — Dennis Ferrer | Just Stay The Night — David Penn, Vintage Culture, Raphaella (125, 11B, lastfm_artist) | Cola — CamelPhat, Elderbrook (122, 2B) → Won't you love again — Bomel, Møme (124, 3B) | 60 |
| Gecko (Overdrive) - Radio Edit — Oliver Heldens, Becky Hill, Oliver Heldens & Becky Hill | Be Right There — Diplo, Sleepy Tom, Sleepy Tom, Cameron Thomas Tatham (125, 9B, playlists) ✗ genre<br>+1 (feat. Sam White) - Radio Edit — Martin Solveig, SAM WHITE (125, 10A, playlists) | One Last Call — Ben Böhmer, Felix Raphael (124, 7B) → Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) | 76 |
| Music Sounds Better With You (Radio Edit) — Stardust | 100% Pure Love — Crystal Waters (120.2, 4B, playlists)<br>I Love It (feat. Charli XCX) — Icona Pop, Charli xcx, Charlie XCX (125.9, 4B, playlists)<br>Fancy Footwork — Chromeo (130, 4A, playlists) | Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) → Dreamcast — Mind Against (124, 6A) | 100 |
| Flowers — MEZIAH, Sweet Female Attitude | Lost In The Feeling — MistaJam, Nu-La (128, 4A, lastfm_artist)<br>Just One Last Time (feat. Taped Rai) — David Guetta, Alexander Ryberg, Taped Rai, Tom Liljegren (128, 5B, cache)<br>Arctic - Bushbaby Remix — Skepsis, Doktor, Bushbaby (140, 5B, cache) ✗ key/BPM | Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → The Fate of Ophelia - The Chainsmokers Remix — Taylor Swift, The Chainsmokers (132, 7B) | 96 |
| Re-Rewind (The Crowd Say Bo Selecta) (feat. Craig David) - Radio Edit — Artful Dodger, Craig David, David Craig | Crazy Love — MJ Cole, Elisabeth Troy, Elizabeth Troy (132, 8A, playlists)<br>Ripgroove — Double 99 (128.1, 8B, playlists) | SOMEBODY TO LOVE — Bomel (125, 8A) ✗ genre → Higher — BLOND:ISH, Black Circle (127, 7B) ✗ genre | 72 |
| B.O.T.A. (Baddest Of Them All) - Edit — Eliza Rose, Interplanetary Criminal | Meet Me In The Middle — LF SYSTEM (130, 8B, lastfm_artist)<br>Jump (Rushing Mix) — Soul Mass Transit System (140, 10A, lastfm_artist)<br>In My Head (feat. Shayan) — Paul Woolford, LF SYSTEM, Shayan (128, 6A, lastfm_artist) ✗ key/BPM | The Fate of Ophelia - The Chainsmokers Remix — Taylor Swift, The Chainsmokers (132, 7B) → Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 96 |
| Sweet Like Chocolate — Shanks & Bigfoot | Pour Me Another One - Conducta Remix — Krept & Konan, Tabitha, Conducta (130, 7B, cache)<br>Pumpin Jumpin — Bushbaby (135, 8B, cache)<br>Had A Loose Tempa — Reek0, Bella Barbe (128, 6B, cache) | Dreamcast — Mind Against (124, 6A) ✗ genre → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) ✗ genre → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre | 92 |
| Gotta Get Thru This — Daniel Bedingfield | Insatiable — Darren Hayes (143.9, 5A, lastfm_artist)<br>Born to Try — Delta Goodrem (133.8, 4B, lastfm_artist)<br>Sleep — ConKi, Rolipso, Runforrest (132, 6A, cache) | Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre | 96 |
| Jerusalema (feat. Nomcebo Zikode) - Edit — Master KG, Nomcebo Zikode | Tshinada (feat. Maxy & Makhadzi) — Master KG, Makhadzi, Maxy (125, 3B, playlists)<br>Di Boya Limpopo (feat. Zanda Zakuza & Makhadzi) — Master KG, Makhadzi, Zanda Zakuza (125, 4B, playlists) ✗ artist repeat<br>Ngwanaka (feat. Maxy) — Master KG, Maxy (124.9, 4A, playlists) ✗ artist repeat | PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 92 |
| Mwaki — Zerb, Sofiya Nzau | Addicted — Zerb, The Chainsmokers, Ink (120, 4A, playlists)<br>Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, lastfm_artist)<br>Movin' To The Sun — HUGEL, Imael Angel, Ultra Naté (125, 4A, lastfm_artist) | SAY MY NAME — Bomel (120, 7B) → SOMEBODY TO LOVE — Bomel (125, 8A) ✗ artist repeat → My Way — Calvin Harris (120, 9A) | 97 |
| Drive (feat. Delilah Montagu) - Edit — Black Coffee, David Guetta, Delilah Montagu | Stuck In Your Love (feat. Azola) — Black Coffee, Azola (123, 9A, playlists)<br>Bloodline feat. Tomas Høffding — Kölsch, Tomas Høffding (123, 11A, playlists) | Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 80 |
| Move — Adam Port, Stryv, Keinemusik, Orso, Malachiii | Yamore — MoBlack, Salif Keita, Benja (NL), Franc Fala, Cesária Evora (120, 12A, playlists)<br>Thandaza — &ME, Rampa, Adam Port, Alan Dixon, Keinemusik, Arabic Piano (123, 11A, playlists)<br>Jamaican (Bam Bam) — HUGEL, SOLTO (FR) (122, 11B, playlists) | The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → Mélina — Bomel, 2TH, Teddy's (125, 10B) | 100 |
| Water — Tyla | Ngozi — Crayon, Ayra Starr (114.7, 2B, playlists) | Won't you love again — Bomel, Møme (124, 3B) ✗ genre → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) ✗ genre | 52 |
| Lady (Hear Me Tonight) - Radio Edit — Modjo | Love Generation — Bob Sinclar, Gary Pine, Gary Nesta Pine, Bob Sinclar Feat. Gary Nesta Pine, Bob Sinclair (128, 3B, playlists)<br>Make Luv — Room 5, Oliver Cheatham (125, 3B, playlists)<br>Ocean Drive — Duke Dumont (115, 1A, playlists) ✗ key/BPM | Needed You — CamelPhat, Vomee (125, 1A) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) | 96 |
| Padam Padam — Kylie Minogue | Timebomb — Kylie Minogue, Matt Schwartz, Paul Harris (128, 8B, playlists)<br>Can't Get You out of My Head — Kylie Minogue (126, 8A, playlists) ✗ artist repeat<br>Padam Padam (ABSOLUTE. Padam All Weekend Remix Edit) — Kylie Minogue, ABSOLUTE. (138, 9B, playlists) ✗ artist repeat, key/BPM | una noche con hugel — HUGEL, Alleh, Yorghaki (122, 6A) ✗ genre → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 84 |
| l0st the pl0t — Becky Hill | Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, playlists) ✗ key/BPM<br>Crazy What Love Can Do — David Guetta, Becky Hill, Ella Henderson (122.9, 9A, playlists) ✗ key/BPM<br>Drinkin' — Joel Corry, MK, Rita Ora (125, 5A, playlists) ✗ key/BPM | Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 88 |
| Say Something — Sonny Fodera | — | SOMEBODY TO LOVE — Bomel (125, 8A) → Higher — BLOND:ISH, Black Circle (127, 7B) | 40 |

### Notes (round 3)

- **No panel change (84.2 → 84.2)** despite 409 more tracks (1,140 staged). I looked into why, and both causes are in the recommendation logic, not the cache:
  1. **The cache step is starved.** `verify()` stops once `searchesLeft` hits 0, so when public playlists have used the 30-search budget, `fromCachePool` never grades a row, even though cache rows need no search. Turn off the Lights gets 1 pick from the full chain and 3 good house picks from the cache step alone. With that one condition relaxed (local experiment, reverted), the panel scores **89.5 / 92.9 / 93.7** on the round 1 / 2 / 3 caches, against 80.4 / 84.2 / 84.2 today, and seeds with 3 picks go 18 → 23 of 25.
  2. **Bridge is genre-blind and order-bound:** BFS returns the first shortest path, so bridges keep using round-1 house tracks (Bomel, HUGEL, Ben Böhmer) even for UKG and amapiano seeds.
  Both posted on the recs agent's newest PR (Kdog128/MixInKey#101), with seeds and picks.
- **Best:** DON'T BELIEVE IT (100: three tech/house picks and an in-lane bridge). **Worst:** Say Something (40), Water (52).
- **High confidence 36.7 %**: the new tech house / UKG / bass house tracks have the lowest Essentia–ReccoBeats key agreement.
- **Next round:** same mix, 400 tracks. If the panel stays flat for rounds 4 and 5 as well, stop growing in dry-run and write up (the stop rule).

## Round 4 — 2026-12-10 (dry-run: staged, not written)

Added **410** new tracks (house 91, crowd 49, tech house 50, uk garage 49, afro house 61, melodic house 42, disco 21, amapiano 23, bass house 24), re-checked 0 existing rows. Calls: reccobeats 455, musicbrainz 222, deezer 577, acousticbrainz 70.

### Audit

- Rows: **1550** (1550 with BPM + key), high confidence **540 (34.8%)**, duplicate groups left: 0
- Staged by lane: house 554, melodic house 153, crowd 153, tech house 140, uk garage 156, afro house 155, disco 79, amapiano 83, bass house 77
- Top genres: house 709, electronic 303, dance 226, tech house 223, edm 217, afro house 177, deep house 164, melodic house 161, uk garage 156, dance pop 153, electro house 109, pop 98, nu disco 87, progressive house 86, techno 84

BPM histogram:

| <100 | 100–104 | 105–109 | 110–114 | 115–119 | 120–124 | 125–129 | 130–134 | 135–139 | 140–144 | 145–149 | 150+ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 6 | 26 | 29 | 119 | 63 | 475 | 424 | 211 | 64 | 68 | 35 | 30 |

Camelot spread:

| 1A | 1B | 2A | 2B | 3A | 3B | 4A | 4B | 5A | 5B | 6A | 6B | 7A | 7B | 8A | 8B | 9A | 9B | 10A | 10B | 11A | 11B | 12A | 12B |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 41 | 56 | 21 | 56 | 93 | 161 | 93 | 57 | 47 | 15 | 58 | 33 | 30 | 36 | 80 | 90 | 77 | 84 | 110 | 82 | 83 | 65 | 57 | 25 |

Rejected candidates by reason (all rounds): mix_segment 913, live 157, non_release 151, too_short 146, mashup 110, bpm_out_of_range 107, skit 45, too_long 44, acapella 41, duplicate 40, sped_up 26, karaoke 10

### Panel: **84.2** (previous round 84.2, +0)

Best: DON'T BELIEVE IT — John Summit, Absolutely (100). Worst: Say Something — Sonny Fodera (40).

| Seed | What's Next | Bridge | Score |
| --- | --- | --- | --- |
| DON'T BELIEVE IT — John Summit, Absolutely | Esa Boca — John Summit, Dillon Nathaniel (126, 3B, playlists)<br>Think About Us — Sonny Fodera, D.O.D, Poppy Baskcomb (128, 3B, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | Won't you love again — Bomel, Møme (124, 3B) → Cola — CamelPhat, Elderbrook (122, 2B) | 100 |
| Witch Doctor (Hot Since 82 Remix) / U Won’t C Me (Accapella) (Mixed) — John Summit | Thin Line — John Summit, Guz (125, 3A, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | direct | 80 |
| Cola — CamelPhat, Elderbrook | Difficult to Love — Elderbrook (116, 4A, playlists)<br>48HRS — Disciples (120, 4B, playlists)<br>Piece Of Your Heart — MEDUZA, Goodboys (124, 3A, playlists) | Needed You — CamelPhat, Vomee (125, 1A) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) | 100 |
| Losing It — FISHER | You Little Beauty — FISHER (124, 11A, playlists)<br>WTF (feat. Amber Van Day) — HUGEL, Amber Van Day (124, 10A, playlists) | Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 80 |
| Piece Of Your Heart — MEDUZA, Goodboys | Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, playlists)<br>Juliet & Romeo — Martin Solveig, Roy Woods (122, 1B, playlists) ✗ key/BPM | PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 76 |
| Turn off the Lights — Chris Lake, Alexis Roberts | Elevate — Noizu (126, 10B, playlists) | SOMEBODY TO LOVE — Bomel (125, 8A) → Higher — BLOND:ISH, Black Circle (127, 7B) | 60 |
| Where You Are — John Summit, HAYLA | When I Talk — deadmau5, Kaskade, Elderbrook, Kx5 (126, 9A, playlists)<br>light years — John Summit, Inéz (138, 9A, playlists) ✗ key/BPM<br>I Can't Wait (feat. Poppy Baskcomb) — Tiësto, Solardo, Poppy Baskcomb (125, 7B, playlists) ✗ key/BPM | SAY MY NAME — Bomel (120, 7B) → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 92 |
| Show Me Love - Extended Mix — Robin S | Finally — CeCe Peniston (120.1, 9B, playlists)<br>Ride on Time — Black Box (118.7, 8A, playlists)<br>Rhythm Is a Dancer — SNAP! (124.3, 8A, playlists) | SAY MY NAME — Bomel (120, 7B) → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 100 |
| Hey Hey — Dennis Ferrer | Just Stay The Night — David Penn, Vintage Culture, Raphaella (125, 11B, lastfm_artist) | Cola — CamelPhat, Elderbrook (122, 2B) → Won't you love again — Bomel, Møme (124, 3B) | 60 |
| Gecko (Overdrive) - Radio Edit — Oliver Heldens, Becky Hill, Oliver Heldens & Becky Hill | Be Right There — Diplo, Sleepy Tom, Sleepy Tom, Cameron Thomas Tatham (125, 9B, playlists) ✗ genre<br>+1 (feat. Sam White) - Radio Edit — Martin Solveig, SAM WHITE (125, 10A, playlists) | One Last Call — Ben Böhmer, Felix Raphael (124, 7B) → Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) | 76 |
| Music Sounds Better With You (Radio Edit) — Stardust | 100% Pure Love — Crystal Waters (120.2, 4B, playlists)<br>I Love It (feat. Charli XCX) — Icona Pop, Charli xcx, Charlie XCX (125.9, 4B, playlists)<br>Fancy Footwork — Chromeo (130, 4A, playlists) | Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) → Dreamcast — Mind Against (124, 6A) | 100 |
| Flowers — MEZIAH, Sweet Female Attitude | Lost In The Feeling — MistaJam, Nu-La (128, 4A, lastfm_artist)<br>Arctic - Bushbaby Remix — Skepsis, Doktor, Bushbaby (140, 5B, cache) ✗ key/BPM<br>FEEL — IZCO (136, 5A, cache) | Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → The Fate of Ophelia - The Chainsmokers Remix — Taylor Swift, The Chainsmokers (132, 7B) | 96 |
| Re-Rewind (The Crowd Say Bo Selecta) (feat. Craig David) - Radio Edit — Artful Dodger, Craig David, David Craig | Crazy Love — MJ Cole, Elisabeth Troy, Elizabeth Troy (132, 8A, playlists)<br>Ripgroove — Double 99 (128.1, 8B, playlists) | SOMEBODY TO LOVE — Bomel (125, 8A) ✗ genre → Higher — BLOND:ISH, Black Circle (127, 7B) ✗ genre | 72 |
| B.O.T.A. (Baddest Of Them All) - Edit — Eliza Rose, Interplanetary Criminal | Meet Me In The Middle — LF SYSTEM (130, 8B, lastfm_artist)<br>Jump (Rushing Mix) — Soul Mass Transit System (140, 10A, lastfm_artist)<br>In My Head (feat. Shayan) — Paul Woolford, LF SYSTEM, Shayan (128, 6A, lastfm_artist) ✗ key/BPM | The Fate of Ophelia - The Chainsmokers Remix — Taylor Swift, The Chainsmokers (132, 7B) → Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 96 |
| Sweet Like Chocolate — Shanks & Bigfoot | Pour Me Another One - Conducta Remix — Krept & Konan, Tabitha, Conducta (130, 7B, cache)<br>Take Me Away — Hans Glader, SOXX (130, 7B, cache)<br>TOY (ATRIP Remix Instrumental) — Chromatics, Atrip (125, 7B, cache) | Dreamcast — Mind Against (124, 6A) ✗ genre → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) ✗ genre → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre | 92 |
| Gotta Get Thru This — Daniel Bedingfield | Insatiable — Darren Hayes (143.9, 5A, lastfm_artist)<br>Born to Try — Delta Goodrem (133.8, 4B, lastfm_artist)<br>Sleep — ConKi, Rolipso, Runforrest (132, 6A, cache) | Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre | 96 |
| Jerusalema (feat. Nomcebo Zikode) - Edit — Master KG, Nomcebo Zikode | Tshinada (feat. Maxy & Makhadzi) — Master KG, Makhadzi, Maxy (125, 3B, playlists)<br>Di Boya Limpopo (feat. Zanda Zakuza & Makhadzi) — Master KG, Makhadzi, Zanda Zakuza (125, 4B, playlists) ✗ artist repeat<br>Ngwanaka (feat. Maxy) — Master KG, Maxy (124.9, 4A, playlists) ✗ artist repeat | PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 92 |
| Mwaki — Zerb, Sofiya Nzau | Addicted — Zerb, The Chainsmokers, Ink (120, 4A, playlists)<br>Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, lastfm_artist)<br>Movin' To The Sun — HUGEL, Imael Angel, Ultra Naté (125, 4A, lastfm_artist) | SAY MY NAME — Bomel (120, 7B) → SOMEBODY TO LOVE — Bomel (125, 8A) ✗ artist repeat → My Way — Calvin Harris (120, 9A) | 97 |
| Drive (feat. Delilah Montagu) - Edit — Black Coffee, David Guetta, Delilah Montagu | Stuck In Your Love (feat. Azola) — Black Coffee, Azola (123, 9A, playlists)<br>Bloodline feat. Tomas Høffding — Kölsch, Tomas Høffding (123, 11A, playlists) | Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 80 |
| Move — Adam Port, Stryv, Keinemusik, Orso, Malachiii | Yamore — MoBlack, Salif Keita, Benja (NL), Franc Fala, Cesária Evora (120, 12A, playlists)<br>Thandaza — &ME, Rampa, Adam Port, Alan Dixon, Keinemusik, Arabic Piano (123, 11A, playlists)<br>Jamaican (Bam Bam) — HUGEL, SOLTO (FR) (122, 11B, playlists) | The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → Mélina — Bomel, 2TH, Teddy's (125, 10B) | 100 |
| Water — Tyla | Ngozi — Crayon, Ayra Starr (114.7, 2B, playlists) | Won't you love again — Bomel, Møme (124, 3B) ✗ genre → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) ✗ genre | 52 |
| Lady (Hear Me Tonight) - Radio Edit — Modjo | Love Generation — Bob Sinclar, Gary Pine, Gary Nesta Pine, Bob Sinclar Feat. Gary Nesta Pine, Bob Sinclair (128, 3B, playlists)<br>Make Luv — Room 5, Oliver Cheatham (125, 3B, playlists)<br>Ocean Drive - Extended Mix — Duke Dumont (115, 1A, playlists) ✗ key/BPM | Needed You — CamelPhat, Vomee (125, 1A) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) | 96 |
| Padam Padam — Kylie Minogue | Timebomb — Kylie Minogue, Matt Schwartz, Paul Harris (128, 8B, playlists)<br>Can't Get You out of My Head — Kylie Minogue (126, 8A, playlists) ✗ artist repeat<br>Padam Padam (ABSOLUTE. Padam All Weekend Remix Edit) — Kylie Minogue, ABSOLUTE. (138, 9B, playlists) ✗ artist repeat, key/BPM | una noche con hugel — HUGEL, Alleh, Yorghaki (122, 6A) ✗ genre → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 84 |
| l0st the pl0t — Becky Hill | Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, playlists) ✗ key/BPM<br>Crazy What Love Can Do — David Guetta, Becky Hill, Ella Henderson (122.9, 9A, playlists) ✗ key/BPM<br>Drinkin' — Joel Corry, MK, Rita Ora (125, 5A, playlists) ✗ key/BPM | Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 88 |
| Say Something — Sonny Fodera | — | SOMEBODY TO LOVE — Bomel (125, 8A) → Higher — BLOND:ISH, Black Circle (127, 7B) | 40 |

### Notes (round 4)

- Panel flat again (84.2). Bridges and What's Next picks are the same as in round 3 for 23 of 25 seeds. The cache step is still starved (see round 3), and BFS keeps finding the same round-1 bridge nodes. High confidence 34.8 %.
- Lane mix holding: house 91, Afro house 61, tech house 50, UK garage 49, crowd 49, melodic 42, bass house 24, amapiano 23, disco 21.

## Round 5 — 2026-12-10 (dry-run: staged, not written)

Added **419** new tracks (house 95, tech house 67, uk garage 60, afro house 63, melodic house 12, disco 35, amapiano 24, bass house 35, crowd 28), re-checked 0 existing rows. Calls: reccobeats 428, musicbrainz 181, deezer 581, acousticbrainz 57.

### Audit

- Rows: **1969** (1969 with BPM + key), high confidence **679 (34.5%)**, duplicate groups left: 0
- Staged by lane: house 649, melodic house 165, crowd 181, tech house 207, uk garage 216, afro house 218, disco 114, amapiano 107, bass house 112
- Top genres: house 822, electronic 374, tech house 319, dance 250, afro house 240, edm 239, uk garage 216, dance pop 181, melodic house 173, deep house 172, electro house 122, nu disco 122, bass house 116, amapiano 107, pop 106

BPM histogram:

| <100 | 100–104 | 105–109 | 110–114 | 115–119 | 120–124 | 125–129 | 130–134 | 135–139 | 140–144 | 145–149 | 150+ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 7 | 36 | 43 | 160 | 92 | 574 | 546 | 253 | 87 | 92 | 41 | 38 |

Camelot spread:

| 1A | 1B | 2A | 2B | 3A | 3B | 4A | 4B | 5A | 5B | 6A | 6B | 7A | 7B | 8A | 8B | 9A | 9B | 10A | 10B | 11A | 11B | 12A | 12B |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 50 | 73 | 31 | 69 | 120 | 204 | 116 | 73 | 58 | 19 | 72 | 41 | 45 | 43 | 101 | 111 | 98 | 108 | 138 | 99 | 111 | 84 | 76 | 29 |

Rejected candidates by reason (all rounds): mix_segment 1107, non_release 195, too_short 187, live 163, bpm_out_of_range 137, mashup 113, skit 54, too_long 54, acapella 51, duplicate 48, sped_up 28, karaoke 18

### Panel: **84.4** (previous round 84.2, +0.2)

Best: DON'T BELIEVE IT — John Summit, Absolutely (100). Worst: Say Something — Sonny Fodera (40).

| Seed | What's Next | Bridge | Score |
| --- | --- | --- | --- |
| DON'T BELIEVE IT — John Summit, Absolutely | Esa Boca — John Summit, Dillon Nathaniel (126, 3B, playlists)<br>Think About Us — Sonny Fodera, D.O.D, Poppy Baskcomb (128, 3B, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | Won't you love again — Bomel, Møme (124, 3B) → Cola — CamelPhat, Elderbrook (122, 2B) | 100 |
| Witch Doctor (Hot Since 82 Remix) / U Won’t C Me (Accapella) (Mixed) — John Summit | Thin Line — John Summit, Guz (125, 3A, playlists)<br>Don't Wake Me Up — James Hype (130, 5A, playlists) | direct | 80 |
| Cola — CamelPhat, Elderbrook | Difficult to Love — Elderbrook (116, 4A, playlists)<br>48HRS — Disciples (120, 4B, playlists)<br>Piece Of Your Heart — MEDUZA, Goodboys (124, 3A, playlists) | Needed You — CamelPhat, Vomee (125, 1A) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) | 100 |
| Losing It — FISHER | You Little Beauty — FISHER (124, 11A, playlists)<br>WTF (feat. Amber Van Day) — HUGEL, Amber Van Day (124, 10A, playlists) | Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 80 |
| Piece Of Your Heart — MEDUZA, Goodboys | Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, playlists)<br>Juliet & Romeo — Martin Solveig, Roy Woods (122, 1B, playlists) ✗ key/BPM | PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 76 |
| Turn off the Lights — Chris Lake, Alexis Roberts | Elevate — Noizu (126, 10B, playlists) | SOMEBODY TO LOVE — Bomel (125, 8A) → Higher — BLOND:ISH, Black Circle (127, 7B) | 60 |
| Where You Are — John Summit, HAYLA | When I Talk — deadmau5, Kaskade, Elderbrook, Kx5 (126, 9A, playlists)<br>light years — John Summit, Inéz (138, 9A, playlists) ✗ key/BPM<br>I Can't Wait (feat. Poppy Baskcomb) — Tiësto, Solardo, Poppy Baskcomb (125, 7B, playlists) ✗ key/BPM | SAY MY NAME — Bomel (120, 7B) → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 92 |
| Show Me Love - Extended Mix — Robin S | Finally — CeCe Peniston (120.1, 9B, playlists)<br>Ride on Time — Black Box (118.7, 8A, playlists)<br>Rhythm Is a Dancer — SNAP! (124.3, 8A, playlists) | SAY MY NAME — Bomel (120, 7B) → Loosen Up — HUGEL, Dawty, Preston Harris (120, 6A) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 100 |
| Hey Hey — Dennis Ferrer | Just Stay The Night — David Penn, Vintage Culture, Raphaella (125, 11B, lastfm_artist) | Cola — CamelPhat, Elderbrook (122, 2B) → Won't you love again — Bomel, Møme (124, 3B) | 60 |
| Gecko (Overdrive) - Radio Edit — Oliver Heldens, Becky Hill, Oliver Heldens & Becky Hill | Be Right There — Diplo, Sleepy Tom, Sleepy Tom, Cameron Thomas Tatham (125, 9B, playlists) ✗ genre<br>+1 (feat. Sam White) - Radio Edit — Martin Solveig, SAM WHITE (125, 10A, playlists) | One Last Call — Ben Böhmer, Felix Raphael (124, 7B) → Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) | 76 |
| Music Sounds Better With You (Radio Edit) — Stardust | 100% Pure Love — Crystal Waters (120.2, 4B, playlists)<br>I Love It (feat. Charli XCX) — Icona Pop, Charli xcx, Charlie XCX (125.9, 4B, playlists)<br>Fancy Footwork — Chromeo (130, 4A, playlists) | Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) → Dreamcast — Mind Against (124, 6A) | 100 |
| Flowers — MEZIAH, Sweet Female Attitude | Lost In The Feeling — MistaJam, Nu-La (128, 4A, lastfm_artist)<br>Chills (Feel My Love) — Oliver Heldens, David Guetta, FAST BOY (135, 5B, cache)<br>Arctic - Bushbaby Remix — Skepsis, Doktor, Bushbaby (140, 5B, cache) | Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → The Fate of Ophelia - The Chainsmokers Remix — Taylor Swift, The Chainsmokers (132, 7B) | 100 |
| Re-Rewind (The Crowd Say Bo Selecta) (feat. Craig David) - Radio Edit — Artful Dodger, Craig David, David Craig | Crazy Love — MJ Cole, Elisabeth Troy, Elizabeth Troy (132, 8A, playlists)<br>Ripgroove — Double 99 (128.1, 8B, playlists) | SOMEBODY TO LOVE — Bomel (125, 8A) ✗ genre → Higher — BLOND:ISH, Black Circle (127, 7B) ✗ genre | 72 |
| B.O.T.A. (Baddest Of Them All) - Edit — Eliza Rose, Interplanetary Criminal | Meet Me In The Middle — LF SYSTEM (130, 8B, lastfm_artist)<br>Jump (Rushing Mix) — Soul Mass Transit System (140, 10A, lastfm_artist)<br>In My Head (feat. Shayan) — Paul Woolford, LF SYSTEM, Shayan (128, 6A, lastfm_artist) ✗ key/BPM | The Fate of Ophelia - The Chainsmokers Remix — Taylor Swift, The Chainsmokers (132, 7B) → Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 96 |
| Sweet Like Chocolate — Shanks & Bigfoot | Pour Me Another One - Conducta Remix — Krept & Konan, Tabitha, Conducta (130, 7B, cache)<br>Take Me Away — Hans Glader, SOXX (130, 7B, cache)<br>TOY (ATRIP Remix Instrumental) — Chromatics, Atrip (125, 7B, cache) | Dreamcast — Mind Against (124, 6A) ✗ genre → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) ✗ genre → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre | 92 |
| Gotta Get Thru This — Daniel Bedingfield | Insatiable — Darren Hayes (143.9, 5A, lastfm_artist)<br>Born to Try — Delta Goodrem (133.8, 4B, lastfm_artist)<br>Sleep — ConKi, Rolipso, Runforrest (132, 6A, cache) | Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre | 96 |
| Jerusalema (feat. Nomcebo Zikode) - Edit — Master KG, Nomcebo Zikode | Tshinada (feat. Maxy & Makhadzi) — Master KG, Makhadzi, Maxy (125, 3B, playlists)<br>Di Boya Limpopo (feat. Zanda Zakuza & Makhadzi) — Master KG, Makhadzi, Zanda Zakuza (125, 4B, playlists) ✗ artist repeat<br>Ngwanaka (feat. Maxy) — Master KG, Maxy (124.9, 4A, playlists) ✗ artist repeat | PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) | 92 |
| Mwaki — Zerb, Sofiya Nzau | Addicted — Zerb, The Chainsmokers, Ink (120, 4A, playlists)<br>Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, lastfm_artist)<br>Movin' To The Sun — HUGEL, Imael Angel, Ultra Naté (125, 4A, lastfm_artist) | SAY MY NAME — Bomel (120, 7B) → SOMEBODY TO LOVE — Bomel (125, 8A) ✗ artist repeat → My Way — Calvin Harris (120, 9A) | 97 |
| Drive (feat. Delilah Montagu) - Edit — Black Coffee, David Guetta, Delilah Montagu | Stuck In Your Love (feat. Azola) — Black Coffee, Azola (123, 9A, playlists)<br>Bloodline feat. Tomas Høffding — Kölsch, Tomas Høffding (123, 11A, playlists) | Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) | 80 |
| Move — Adam Port, Stryv, Keinemusik, Orso, Malachiii | Yamore — MoBlack, Salif Keita, Benja (NL), Franc Fala, Cesária Evora (120, 12A, playlists)<br>Thandaza — &ME, Rampa, Adam Port, Alan Dixon, Keinemusik, Arabic Piano (123, 11A, playlists)<br>Jamaican (Bam Bam) — HUGEL, SOLTO (FR) (122, 11B, playlists) | The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) → Mélina — Bomel, 2TH, Teddy's (125, 10B) | 100 |
| Water — Tyla | Ngozi — Crayon, Ayra Starr (114.7, 2B, playlists) | Won't you love again — Bomel, Møme (124, 3B) ✗ genre → PYHU (Put Your Hands Up) — HUGEL, Kurd Maverick (123, 4B) ✗ genre → Bad Dreams - HUGEL Remix — Teddy Swims, HUGEL (120, 5A) ✗ genre | 52 |
| Lady (Hear Me Tonight) - Radio Edit — Modjo | Love Generation — Bob Sinclar, Gary Pine, Gary Nesta Pine, Bob Sinclar Feat. Gary Nesta Pine, Bob Sinclair (128, 3B, playlists)<br>Make Luv — Room 5, Oliver Cheatham (125, 3B, playlists)<br>Ocean Drive - Extended Mix — Duke Dumont (115, 1A, playlists) ✗ key/BPM | Needed You — CamelPhat, Vomee (125, 1A) → The Sun — Ben Böhmer, Oh Wonder (124, 12B) → Manitoumani - Lamomali X Synapson & Bomel Remix — -M-, Synapson, Bomel, Toumani Diabaté, Sidiki Diabaté, Fatoumata Diawara (123, 11B) | 96 |
| Padam Padam — Kylie Minogue | Timebomb — Kylie Minogue, Matt Schwartz, Paul Harris (128, 8B, playlists)<br>Can't Get You out of My Head — Kylie Minogue (126, 8A, playlists) ✗ artist repeat<br>Padam Padam (ABSOLUTE. Padam All Weekend Remix Edit) — Kylie Minogue, ABSOLUTE. (138, 9B, playlists) ✗ artist repeat, key/BPM | una noche con hugel — HUGEL, Alleh, Yorghaki (122, 6A) ✗ genre → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 84 |
| l0st the pl0t — Becky Hill | Lose Control — MEDUZA, Becky Hill, Goodboys, Goodboys (124, 5A, playlists) ✗ key/BPM<br>Crazy What Love Can Do — David Guetta, Becky Hill, Ella Henderson (122.9, 9A, playlists) ✗ key/BPM<br>Drinkin' — Joel Corry, MK, Rita Ora (125, 5A, playlists) ✗ key/BPM | Mwaki - Tiësto's VIP Mix — Zerb, Sofiya Nzau, Tiësto (128, 6A) → Blame (feat. John Newman) — Calvin Harris, John Newman, Som Livre (128, 5A) | 88 |
| Say Something — Sonny Fodera | — | SOMEBODY TO LOVE — Bomel (125, 8A) → Higher — BLOND:ISH, Black Circle (127, 7B) | 40 |

### Notes (round 5) — stopping the dry-run rounds

- Panel 84.4 (+0.2, one more Bridge hop passing genre). Rounds 3–5 moved the panel by +0.0, +0.0, +0.2 while the staged cache grew 731 → 1,969. That's flat by the stop rule's intent ("3 rounds in a row don't improve"), so the dry-run growth stops here.
- **Where the cache stands (staged, not written):** 1,969 tracks with BPM + key from 335 artists. Lanes: house 649, Afro house 218, UK garage 216, tech house 207, crowd 181, melodic house 165, disco 114, bass house 112, amapiano 107. That's 65.5 % core, 25.3 % neighbours, 9.2 % crowd (target 60/25/15; crowd-pleaser artists tagged "house" get filed as house). High confidence: 679 (34.5 %). Duplicates left: 0. 2,837 artists wait in the frontier.
- **Why the panel stopped moving (and what would help):**
  1. *The engine can't use the cache* (recs agent, Kdog128/MixInKey#101 comment): `verify()` stops at the 30-search budget before the cache step grades anything. Relaxing that one condition is worth about +9.5 points on today's cache (84.2 → 93.7, measured on round 3's cache), and the gain grows with the cache.
  2. *Bridge is genre-blind and order-bound* (same comment): adding tracks only changes a bridge when it creates a shorter path, so UKG and amapiano seeds keep bridging through round-1 house tracks.
  3. *The panel can't see production.* Without Supabase credentials the panel's cache is the staged set. Production's ~180 rows (and their Last.fm genres) aren't in it.
- **Why high confidence is stuck near 35 %:** ReccoBeats and Essentia agree on BPM for 94 % of tracks but on the exact Camelot key for only 38 % (27 % tech house and UK garage, 10 % bass house). 64 % are within one step or relative. A third key opinion is needed: **GetSongBPM (free with a key)** and **SoundNet (1,000/day)** are already wired in as tie-breakers but can't run without `GETSONGBPM_API_KEY` / `RAPIDAPI_KEY`. AcousticBrainz covers only pre-2022 tracks, and raised 16 of 175 rows when re-checked. At 35 %, 10,000 high-confidence tracks would take about 29,000 staged; with a third source most disputed keys resolve one way or the other.
- **Next steps, in order:** (1) set the env vars (see `qa/CACHE_HANDOFF.md`) and apply Kdog128/MixInKey#112; (2) run `pnpm cache:build apply` to write the 1,969 staged rows, then rounds live, where GetSongBPM/SoundNet re-check the 1,290 low rows (SoundNet at 1,000/day); (3) once the recs agent unblocks the cache step, re-run the panel: expect about 94 on this cache.

## Re-scored after review fixes (2026-12-10)

Code review on Kdog128/MixInKey#116 found three scoring problems and a looser confidence rule than the brief asks for. All are fixed, and every round has been re-scored on its own staged rows (round ≤ N):

- What's Next picks are alternatives, not a sequence. Each is now checked against the seed for key/BPM; before, each was checked against the previous pick. Bridge hops are still checked hop to hop.
- A pick whose cached row has empty genre tags now falls back to its artist's tags, as the engine does.
- A bridge's last edge (last hop, or the start for a direct path, into the target) is held to the same key/BPM rule as the hops; it was unchecked.
- **High confidence now needs the same two sources to agree on both BPM and key.** Before, a BPM majority and a key majority from different sources were enough. 11 staged rows dropped to low: **668 of 1,969 (33.9 %)** high, was 679 (34.5 %).

| Round | 0 | 1 | 2 | 3 | 4 | 5 |
| --- | --- | --- | --- | --- | --- | --- |
| Panel (re-scored) | 40.2 | 80.6 | 85.1 | 85.1 | 85.1 | 85.1 |

The conclusion holds. Rounds 3–5 are flat (now exactly), for the reasons in the round 5 notes: the What's Next cache step is starved by the search budget, and Bridge is genre-blind.


# Office presence: who is really in room 310

Status: study and proposal (no app code). Stream W27, 2026-12-14.
Question: booking a week and never coming is the problem. What is the best way to know who is actually in the office?
Everyone in the room has agreed in advance. Nothing sneaky.

This is a technical study, not legal advice. The legal parts say what the sources say and what I could not verify.
Facts about the Pi marked "to check" were not looked at: I have no access to it.

## 1. Summary

Recommendation in five lines:

1. Main passive signal: Wi-Fi association on the office hotspot. The Pi already runs it, so cost is zero euros and no new hardware.
2. Fallback and seat signal: a one-tap check-in in the app, reachable from an NFC sticker (or QR) on each desk. About 10 euros in total.
3. Identity never leaves the room: the Pi keeps the MAC-to-person table locally and sends only "person X is present" to the Worker.
4. The app shows "here now", flags "booked but not arrived", and after a grace period offers the seat to others (claim first, release later). Anyone can opt out of Wi-Fi and use the tap check-in instead. Nobody is exempt from the rule.
5. Reject: camera (law and creepiness), phone apps with BLE (iOS background limits), face or any biometric (banned for attendance by the Garante). Keep BLE tags and desk sensors only as a phase 4 if Wi-Fi proves too weak.

## 2. Setup and what it implies

- An Orange Pi 5+ (Rocky 9, host plumjuice-frontend) runs the wall display and the office hotspot, subnet 192.168.10.x, with dnsmasq. It also runs the cluster frontend. It can reach the Worker (Cloudflare IPs are pinned in /etc/hosts because Sapienza blocks part of them).
- The app is Hono on Cloudflare Workers plus D1. People are identified by a device token after typing a name once. There is already a pairing pattern for the Pi: the display code and an httpOnly display token (worker/display.ts), which can only read one endpoint.
- 10 people, 10 seats, iOS and Android phones, laptops with mixed OS.
- Owner rule: the room page must stay light. Everything below keeps presence out of the room bundle: one small field in the existing week payload, the rest lazy-loaded or admin-only.
- Sapienza public IPs are shared by the whole campus. Checking "requests from our IPs" at the Worker therefore cannot tell room 310 from a lecture hall (to check once: compare CF-Connecting-IP from the Pi and from a phone on eduroam).

## 3. Options compared

Scores: Who = tells which person. Seat = tells which seat. Works = all 10 people, iOS and Android, without installing a native app.
Costs are rough market prices in euros (not quotes).

| Option | Who | Seat | Works for all 10 | Cost | Effort | Law/privacy risk | Verdict |
|---|---|---|---|---|---|---|---|
| A. Wi-Fi association on the hotspot | yes (enrolled phone or laptop) | no (room level) | yes, with caveats | 0 | medium, Pi service plus enroll page | low | main signal |
| B. In-app check-in, NFC sticker or QR per desk | yes (device token) | yes (tag per seat) | yes (Android Web NFC not needed: a URL tag opens the page) | about 10 | low | lowest | fallback and seat signal |
| C. BLE: phone app | yes | partly | no (iOS background limits, needs native app) | 99/yr Apple fee plus app work | high | medium | reject |
| D. BLE: Pi or ESP32 scans phones passively | needs IRK per phone | weak | flaky | 0 to 60 | high | medium | reject |
| E. BLE: keychain tags plus scanner | yes (tag id) | weak to medium | yes (no phone app) | 60 to 150 | medium | low to medium | phase 4 option |
| F. Laptop agent (script pings API) | yes | no | needs 3 OS builds, covers only laptops | 0 | medium to high | medium (feels like spyware) | skip |
| G. Desk sensors (mmWave/PIR per seat, ESP32) | no (inferred from booking) | yes | yes (nothing to carry) | 80 to 120 | high (10 units, power, firmware) | low to medium | phase 4 option |
| H. Camera, count only | no | no | yes | 20 to 40 | high | high (art. 4 comma 1 applies) | reject |
| I. Camera, identity or face | yes | yes | yes | 20 to 40 | very high | very high (biometric, banned for attendance) | reject |
| J. Monitor power, USB dock, smart plug | no | yes | partly | 100 to 150 | medium | low | skip |
| K. Cluster login (who and ssh on the frontend) | yes, only for cluster users | no | no | 0 | low | low | optional extra hint only |

### A. Wi-Fi association on the office hotspot (main signal)

How it works: the Pi lists the stations associated to its AP and maps MAC to person with a table only the Pi has.

- Source of data on the Pi, both exist on Linux: `iw dev <wlan> station dump` (kernel nl80211, gives MAC, signal dBm, inactive time, works with hostapd or NetworkManager hotspots) or `hostapd_cli all_sta` if hostapd runs the AP ([hostapd_cli man page](https://manpages.debian.org/testing/hostapd/hostapd_cli.1)). dnsmasq leases add IP and hostname. Which software runs the hotspot is to check.
- Who: yes, after a one-time enroll of the person's phone and/or laptop. Seat: no, only "somewhere in range". Seat comes from the booking, or from option B.
- MAC randomisation is the main trap, and it is manageable:
  - iOS 14+ uses one private address per network. Default is Fixed for WPA2 or stronger and Rotating (new address every 2 weeks) for open, WEP, WPA, captive portal networks. In iOS 18 forgetting the network also forgets the address, unless it was forgotten less than 24 hours earlier ([Apple, private Wi-Fi addresses](https://support.apple.com/en-nz/102509), [Apple platform security](https://support.apple.com/guide/security/secb9cb3140c)). So: the hotspot must be WPA2-PSK or WPA3, never open or with a captive portal.
  - Android 10+ uses a randomised but persistent address per network profile (SSID, security type); it survives forgetting and re-adding the network until a factory reset. Android 12+ uses non-persistent randomisation in some listed cases, which I did not retrieve ([AOSP MAC randomisation behaviour](https://source.android.com/docs/core/connect/wifi-mac-randomization-behavior)). Test on the actual phones.
  - Consequence: enrolment must be done while connected to this hotspot, and re-enrolment must be one tap. Do not ask people to turn private addresses off: it is the less private setting and unnecessary.
- Reliability: phones sleep their Wi-Fi. Home Assistant users report that router-based presence flaps for iPhones, and fix it with a longer "consider away" delay, a second probe, or not relying on events ([example 1](https://community.home-assistant.io/t/unifi-device-tracker-thinks-phone-keeps-going-off-the-network/461170), [example 2](https://community.home-assistant.io/t/continuing-my-unifi-presence-detection-woes/162102)). The AP also keeps a silent station associated until its inactivity timer (hostapd default 300 s) runs out. So: present = seen in the station list or answering an ARP probe in the last 15 to 20 minutes; absent only after that. The first week is a measurement phase.
- False positives: someone in the corridor, the kitchen or the next room may still be associated. Use a signal threshold per station if the AP is inside the room, otherwise accept "in the office area".
- False negatives: a phone with Wi-Fi off, or never joined to the hotspot. Incentive that helps: the cluster is reachable on this subnet, laptops will join anyway; phones need auto-join on (to check: the hotspot has uplink internet, otherwise phones will drop it).
- Battery: none beyond normal Wi-Fi use. Maintenance: re-enrol after a phone reset.
- Cost: 0 euros. Effort: a small Pi service (python3 exists on Rocky) plus an enroll page, a Worker endpoint and a few tables.
- Law: MAC addresses of phones are personal data once tied to a person ([AEPD guide on Wi-Fi tracking](https://www.aepd.es/guides/wi-fi-tracking-technologies-guidance-for-data-controllers.pdf)). Keeping the table on the Pi and sending only person ids to the cloud minimises it. Strangers' devices are ignored and never stored (a counter at most).

### B. Check-in in the app (manual, NFC tag, QR)

- Plain button "I'm here" in the You tab: 1 tap, no hardware.
- NFC sticker on each desk (NTAG213 type, about 0.5 to 1 euro each) holding a normal URL such as the app address plus the seat number. Android reads URL tags and opens the browser; Chrome's Web NFC (read from a page) is Android-only and not needed for this, since the tag is just a link ([Chrome Web NFC](https://developer.chrome.com/docs/capabilities/nfc)). iPhones from the XS onward read NDEF URL tags in the background and show a "open in Safari" banner (general knowledge, not re-verified here).
- QR code at the desk as the same link for older phones: 3 taps (camera, tap banner, tap check-in).
- Who: the device token already in the browser. Seat: yes, the tag carries it. This is the only option that tells who and which seat exactly.
- Caveat to test: a home-screen web app on iOS can keep its storage separate from Safari. If people use the installed version, the link must open the installed app or sign them in again. Check how people use the site.
- Weakness: it relies on people remembering (the same habit problem), and anyone with the URL could tap it from home. Fine for a trusted peer group; it is not security.
- Cost: about 10 euros. Battery: none. Maintenance: none.
- Law: lowest. A person deliberately records their own presence.

### C. BLE with a phone app (reject)

- A web page cannot scan or advertise Bluetooth in the background. Web Bluetooth is not in iOS Safari (general knowledge, not re-verified), so this needs native iOS and Android apps.
- iOS: while an app is in the background, the local name is not advertised and service UUIDs go to an undocumented "overflow" area that only other iOS devices can decode ([Apple forum](https://developer.apple.com/forums/thread/814450)). Background scanning is slowed or stopped unless you scan for specific services ([Apple forum on background scanning](https://developer.apple.com/forums/thread/815286), anecdotal).
- iBeacon region monitoring can wake a killed app, but only for a short moment, with anecdotal reliability of about 48 of 50 wakes and open reports of regressions on iOS 26 ([Apple forum](https://developer.apple.com/forums/thread/797542), [iOS 26 report](https://developer.apple.com/forums/thread/826964)).
- Android: background scanning needs a foreground service, scan filters, and background location permission on Android 10+; vendor power managers can still block it ([Android docs](https://developer.android.com/develop/connectivity/bluetooth/ble/background), [Doze write-up](https://proandroiddev.com/background-ble-scan-in-doze-mode-on-android-devices-3c2ce1764570)).
- Cost: Apple developer program (99 euros a year, general knowledge) plus real app work and store or TestFlight handling for 10 people. Not worth it.

### D. BLE: the Pi or an ESP32 scans phones passively (reject)

- Phones rotate their Bluetooth address. To recognise one you need its Identity Resolving Key, which is captured by pairing the phone to a special device (ESPresense Enroll, irk-capture). It then works with Home Assistant's Private BLE Device ([HA docs](https://www.home-assistant.io/integrations/private_ble_device), [ESPresense Apple page](https://espresense.com/apple), [HA community write-up](https://community.home-assistant.io/t/ble-apple-presence-detection-esphome-irk-working-solution/979918)).
- Users report inconsistent results and not_home flapping, because idle phones advertise rarely. Android in particular is rated unreliable.
- Pairing and key handling for 10 phones, and key loss after OS resets, makes this a support burden. Reject.

### E. BLE keychain tags plus a scanner (phase 4 option)

- Tags: cheap iBeacon or Eddystone keychains, 5 to 15 euros each, CR2032 battery, typically 1 to 2 years. AirTag and Tile do not work: their ids rotate and are meant for the vendor network.
- Scanner: the Pi's own Bluetooth if it has one (to check: `bluetoothctl list`, vendor kernel 5.10, BlueZ on Rocky), or an ESP32 (4 to 8 euros each) running ESPHome or ESPresense.
- Who: yes, by tag id. Seat: weak. In a 6.0 x 3.8 m room with seats about 1.6 m apart, RSSI is too noisy for a seat; with one ESP32 per seat and a tight threshold it becomes medium. Realistically room level only.
- Works on iOS and Android because nothing runs on the phone. The cost is a physical object that people must carry: a forgotten key tag looks like a no-show, the exact error we are trying to remove. Tags also die silently.
- Law: a worn tag is the closest to a classic badge. It is a presence record, but it is a tracker the person carries, so the notice must be explicit.
- Total: 10 tags (about 60 euros) plus scanners (0 to 60 euros).

### F. Laptop agent (skip)

- A script on each laptop pings the API when it can reach the office net. It covers only laptops, needs Linux, macOS and Windows variants (10 people, mixed), must run unattended, and breaks silently after updates.
- It overlaps with A (a laptop on the hotspot is already seen by A), and it adds software that people may feel as monitoring. The legal debate about "work tools" in art. 4 comma 2 is only needed here. Not worth it.
- A cheap version of the same idea needs no install: the laptop is enrolled in A like any other device.

### G. Desk sensors (phase 4 option)

- A mmWave radar (LD2410, about 3 to 6 euros) plus an ESP32 (4 to 8 euros) gives static presence, so someone sitting still is seen. ESPHome supports it natively ([ESPHome LD2410](https://esphome.io/components/sensor/ld2410.html), [price and details](https://www.atomic14.com/esp32/sensors/hlk-ld2410/)). A bare PIR misses still people (general knowledge).
- Seat: yes. Who: no, only inferred from the booking. A wrong person in a seat reads as the booked person present.
- 10 seats cost 80 to 120 euros, plus USB power per desk, mounting, tuning, and 10 more Wi-Fi clients. Law risk is low (no images, no identity), but people may dislike a radar under the desk.
- Good complement to A later: A says "Lorenzo is in the office", G says "seat 1 is occupied". Together they flag "booked seat empty but person here: sitting elsewhere".

### H and I. Camera (reject)

- Count only is technically possible on the Pi (RK3588 has an NPU), with no frames stored. It still counts as an audio-visual installation under art. 4 comma 1 of the Statuto dei Lavoratori, which in an employment context needs a union agreement or labour inspectorate authorisation, and the consent of the workers does not replace it, per the sources below.
- Identity needs face recognition. That is biometric data (GDPR art. 9). In February 2024 the Garante issued five decisions against facial recognition for attendance and said Italian law gives no basis for biometrics in attendance control ([Diritto Bancario](https://www.dirittobancario.it/art/controllo-presenze-no-al-riconoscimento-facciale-dei-lavoratori), [Cybersecurity360](https://www.cybersecurity360.it/news/riconoscimento-facciale-sul-posto-di-lavoro-il-garante-privacy-sanziona-cinque-societa-ecco-perche/)). The same reasoning covers fingerprints.
- Besides law, a camera in a shared work room feels like surveillance and undermines the agreement of the group. Reject both.

### J. Monitor power, USB dock, smart plug (skip)

- Monitors do not report power state to the network. A smart plug with energy metering per seat (10 to 15 euros each) shows that a charger or monitor draws power, which says the seat is in use but not by whom and is blind when a laptop is full. USB dock detection needs a laptop agent (option F). Low value, skip.

### K. Cluster logins (optional hint)

- People who log into the plumjuice frontend leave `last` and Slurm records on the Pi. A login from 192.168.10.x proves presence for those people. It reads system logs for a purpose other than the one users expect, so only with a clear notice, and only as a hint. Option A already covers these people better. Not recommended.

## 4. Law and rules (Italy, EU, university)

Read this as a checklist to confirm with Sapienza's data protection officer (DPO), not as a legal opinion.

1. This is personal data. A phone MAC or a presence time tied to a name is personal data under GDPR. The controller is whoever decides purposes and means: in practice the owner of the app on behalf of the room, unless Sapienza is involved. The "household" exception does not fit a work room.
2. Statuto dei Lavoratori art. 4 (law 300/1970, as changed by d.lgs. 151/2015), from the sources I found ([Brocardi](https://www.brocardi.it/statuto-lavoratori/titolo-i/art4.html), [pmi.it](https://www.pmi.it/impresa/normativa/103909/controllo-a-distanza-dei-lavoratori.html), [Il Sole 24 Ore](https://ntplusdiritto.ilsole24ore.com/art/i-controlli-datori-lavoro-seguito-job-act-AEoyhsp)):
   - comma 1: tools that can also allow remote control of workers (cameras and similar) may be installed only for organisational and production needs, safety, or protecting assets, and only with a union agreement (RSU/RSA) or authorisation of the labour inspectorate;
   - comma 2: the rule of comma 1 does not apply to tools the worker uses to do the job, nor to tools that record access and presence, so a presence list is the standard case that does not need the agreement;
   - comma 3: data may be used for all purposes of the employment relationship only if the worker is given adequate information about the tools and how controls happen, and GDPR is respected.
   - Written consent of the workers does not replace the agreement or authorisation (a criminal Cassazione ruling is cited in one of the sources). That is about cameras and comma 1. It is the reason cameras are out.
3. Who is a "lavoratore" here. The 10 are PhD students (borsa), a postdoc and others. I found no source on whether art. 4 applies to PhD students or research fellows, and the legal nature of the PhD grant is not an ordinary employment contract. The WP29 opinion on data processing at work covers all kinds of workers, not only employees ([WP29 Opinion 2/2017](https://gdpr-text.com/en/guidelines/dataprocessingatwork/)). So do not rely on the exception: behave as if employment rules apply.
4. Consent. WP29 and the EDPB say consent from employees is rarely free because of the power imbalance, unless refusing has no consequences ([WP29 Opinion 2/2017](https://gdpr-text.com/en/guidelines/dataprocessingatwork/); EDPB Guidelines 05/2020 on consent, section on imbalance of power, not opened by me). Here the people are peers and the system is for seat fairness, which is a better case. Still, "everyone said yes" is a good practice, not the legal base. Design so that consent is real:
   - opt in per person, opt out any time, no penalty beyond using the tap check-in;
   - an "I agree" action in the app that records the date, and a revoke button;
   - legitimate interest (fair use of scarce seats) as the stated base, with the notice below.
5. Notice (GDPR art. 13) in one page, in plain Italian and English: what is recorded (first and last time seen each day, which devices), why (seat fairness), who sees it (the 10 signed-in people see "here now"; stats rules below), how long it is kept, how to opt out and delete, and that it is never used to assess work or presence at work by any supervisor.
6. Peer-only rule. The strongest protection is that no supervisor, department or Sapienza office gets per-person presence data. If that cannot be guaranteed, the employment rules above apply in full. State in the notice that the data is not exported to third parties.
7. DPIA. Systematic monitoring of people in a work context can trigger a data protection impact assessment (WP248 criteria, not opened by me). For 10 volunteers with local identifiers and short retention, a short "DPIA-lite" note in the repo is enough. Ask the DPO to confirm.
8. Biometrics and cameras: out (see H and I).
9. University network. The hotspot already exists. Ask the departmental IT contact (already involved for the Cloudflare block) that running a hotspot with DHCP and NAT behind the campus network is allowed, because the presence system makes it more visible, not different.
10. Cloudflare D1 is already the data store. Presence data goes in the same database and the same retention and deletion promises apply.

## 5. Recommended design

### 5.1 Principle

Two signals, one rule: a person counts as present if either signal says so. Passive when it works, a tap when it does not.

- Signal 1, automatic: the Pi sees the enrolled phone or laptop on the hotspot.
- Signal 2, manual: the person taps "I'm here" in the app, or taps the NFC sticker at the desk.
- A person who opts out of signal 1 uses signal 2. If they do neither, they are treated like everyone else: the booking can be released after the grace time.

### 5.2 Parts

Pi (private repo, owner OK per step, not in this public repo):
- `presence` service, every 30 s: read stations from `iw dev <wlan> station dump`, look up the local enrolled table, probe stale clients with ARP, keep a per-person last-seen. Send to the Worker on change and every 5 minutes as heartbeat. If the Worker is unreachable, queue up to 24 hours and send later.
- Enroll page on the Pi, served only to the hotspot subnet. The person is signed in to the app, taps "Add this device", gets a 6-digit code, opens the Pi page from the hotspot, types the code. The Pi asks the Worker to redeem the code, learns the person id, and stores MAC to person locally (file mode 600). The MAC never goes to the cloud.
- Unknown MACs (guests) are not stored; a counter "N unknown devices" is allowed for the display.
- Raw station data stays in RAM or a log rotated within 24 hours.

Worker (a later stream, new migration, not now):
- `POST /api/presence/report` with a presence token (its own token, like the display token, scoped to this write only; set and revoked in admin).
- `POST /api/presence/checkin` (signed-in device, optional seat) and `/api/presence/enroll-code`.
- Tables (sketch): `presence_day(person_id, date, first_seen, last_seen, source)` one row per person per day, updated with upserts; `presence_consent(person_id, passive_on, agreed_at, revoked_at)`; short-lived `enroll_codes`. No per-minute rows. Expected writes: below 2,000 a day with transition plus heartbeat reporting, far inside D1's free tier.
- Presence is not written into the immutable events/history log (it would conflict with deletion rights). It has its own table with its own purge.
- A scheduled Worker (cron trigger) purges old rows.

App (phase 2 and later, lazy-loaded, light):
- One small field in the week payload: for today only, per seat `here` and `late` flags. No new request on the room page.
- Room: the seat of a present person gets a clear "here" mark; a booked seat past start time with nobody there gets a quiet "not arrived" mark; after the grace time it gets "free to take".
- Seat sheet: "arrived 09:12" or "not seen yet".
- You tab: Presence settings (turn passive on or off, list of my enrolled devices with remove, "I'm here" button, "delete my presence data"), plus my own history ("you showed up 17 of 20 booked days").
- /tv display: the count "6 in the office" and no names (visitors look at the wall). Names are shown to signed-in people only.

### 5.3 No-show rule (the point of the project)

- Grace: a booked seat with no presence is flagged "not arrived" at start time plus 30 minutes, offered to others (claim now) at plus 60 minutes, released at plus 90 minutes unless the person checks in or is seen. Values are admin settings.
- Claiming: the other person books the same seat for the rest of the day; the original booking is marked "released: no-show" (keeping what happened, so stats stay honest).
- Fixed-seat owners: same rule through the existing release mechanism (a day released, not the seat lost).
- Safety: never release when the presence feed is unhealthy (no Pi heartbeat for 10 minutes) or when the person has an "away" mark. Unknown is not absent.
- A person who arrives after a release gets the next free seat, and the app tells them plainly why.

### 5.4 Stats and nudges

- Personal: show-up rate and a streak, visible only to the person and the admin.
- Group: overall booked-versus-came rate and number of seats released this week, with no names.
- Nudge, not shame: after 3 no-shows in 30 days the person sees a friendly note in the You tab. The group decides together if anything stronger is needed.
- Admin sees per-person numbers to settle disputes, and the notice says so.

### 5.5 Retention

- Pi: nothing kept beyond 24 hours except the enrolled table.
- Worker: `presence_day` rows for 90 days; after that only per-person monthly counts (came, booked, released) are kept until the end of the academic year, then removed. Enroll codes expire in 10 minutes.
- Delete on request: a person's presence rows and devices are removed immediately; the Pi table entry is removed at the next sync.
- Offboarding: when someone leaves the room, the admin deletes their person and everything above goes with it.

### 5.6 Failure and abuse

- The aim is honest people getting an accurate record, not stopping someone determined to cheat (for example, a phone left at the desk, or tapping the NFC link from home). Do not add friction for that.
- The presence token only writes presence and is revocable. Rate limit the report endpoint like the existing attempt limit.
- Time source for "late" is the Worker clock, in Rome time like the rest of the app.

## 6. Phased plan

| Phase | What | Needs | Exit test |
|---|---|---|---|
| 0, one week | Measure on the Pi (read only, logged to RAM): which phones stay associated, do iOS and Android keep the same address, what flaps. Check hotspot software, Bluetooth, Pi position and signal. Write the notice and collect "ok" from all 10. Ask the DPO the questions in section 4. | Owner at the Pi, 30 min | At least 8 of 10 phones seen steadily in a full week |
| 1 | In-app "I'm here", NFC stickers and QR per seat, "here now" on the seat sheet, personal history. No auto-release, no Pi change. | Migration, 2 routes, small UI, 10 euros of stickers | People use it for a week |
| 2 | Pi presence service, enroll flow, merged signal, "not arrived" mark and "free to take" claim. | Pi install, owner OK per step | No false "free to take" in a week |
| 3 | Auto-release with grace, show-up stats, nudge, retention job, delete-my-data. | Cron trigger | Group agrees the rule works |
| 4, only if needed | Pick one: BLE keychain tags (room level, who) or mmWave per seat (seat level, not who). | 60 to 150 euros, firmware | A measured gap that Wi-Fi plus tap cannot close |

Each phase can stop the project if it already solves the problem. The only phase that needs the Pi is 2.

## 7. Open questions for the owner

1. Who owns the data, you or Sapienza? Is the DPO to be asked? Recommendation: keep it a peer-only system (no supervisor or department access to per-person data), write that in the notice, and send the DPO a three-line question before phase 2.
2. Is anyone in the 10 a supervisor of someone else, or could a supervisor ask for the data? Recommendation: if yes, remove that person's access to per-person presence and tell everyone; employment rules then apply in full.
3. Does the hotspot give internet (NAT) and is it the only way to reach the cluster? Recommendation: yes to both if possible, because then people join it anyway and phones auto-join. If phones do not join, passive coverage will be low and phase 1 becomes the main signal.
4. Grace times: flag at plus 30 minutes, offer to others at plus 60, release at plus 90 after the booked start. Recommendation: start with these, as admin settings, and apply to fixed seats too through the existing release day.
5. Who sees "here now"? Recommendation: all signed-in people see names; the wall display shows only a count.
6. Who sees no-show stats? Recommendation: each person sees their own, the group sees only totals, the admin sees all. No leaderboard.
7. Opt-out: is "tap check-in instead of Wi-Fi, or be released like everyone else" acceptable? Recommendation: yes. It is fair and keeps the opt-out real.
8. Retention: 90 days of daily first and last seen, then monthly counts until the end of the academic year. Recommendation: accept.
9. Pi work: may a small `presence` service and an enroll page be installed on plumjuice-frontend? Recommendation: yes, one step at a time with your OK, in the private display repo and not in this public one. Also tell me what runs the hotspot (hostapd or NetworkManager) and whether the Pi has Bluetooth.
10. NFC stickers: OK to put one on each desk (about 10 euros) and to ask everyone to use Safari or the installed app consistently? Recommendation: yes; I will first check how the app is installed on iOS so the tag link signs people in.
11. Guests and visitors: unknown devices are ignored and not stored. Recommendation: accept.
12. Written agreement: one page, an "I agree" button in the app that records the date, and a revoke button. Recommendation: I write the page after you answer questions 1 and 2, and everyone confirms in the app before phase 2 starts.

## 8. Sources

Wi-Fi addresses
- Apple, private Wi-Fi addresses: https://support.apple.com/en-nz/102509
- Apple platform security, Wi-Fi privacy: https://support.apple.com/guide/security/secb9cb3140c
- Android, MAC randomisation behaviour: https://source.android.com/docs/core/connect/wifi-mac-randomization-behavior
- hostapd_cli: https://manpages.debian.org/testing/hostapd/hostapd_cli.1
- Router presence flapping reports: https://community.home-assistant.io/t/unifi-device-tracker-thinks-phone-keeps-going-off-the-network/461170 and https://community.home-assistant.io/t/continuing-my-unifi-presence-detection-woes/162102

Bluetooth and NFC
- iOS BLE advertising in background: https://developer.apple.com/forums/thread/814450
- iOS BLE scanning, background: https://developer.apple.com/forums/thread/815286
- iBeacon region monitoring reports: https://developer.apple.com/forums/thread/797542 and https://developer.apple.com/forums/thread/826964
- Android BLE in background: https://developer.android.com/develop/connectivity/bluetooth/ble/background and https://proandroiddev.com/background-ble-scan-in-doze-mode-on-android-devices-3c2ce1764570
- Home Assistant Private BLE Device and IRK: https://www.home-assistant.io/integrations/private_ble_device, https://espresense.com/apple, https://community.home-assistant.io/t/ble-apple-presence-detection-esphome-irk-working-solution/979918
- Web NFC (Chrome, Android): https://developer.chrome.com/docs/capabilities/nfc
- Desk sensor, LD2410: https://esphome.io/components/sensor/ld2410.html and https://www.atomic14.com/esp32/sensors/hlk-ld2410/

Law
- Statuto dei Lavoratori art. 4: https://www.brocardi.it/statuto-lavoratori/titolo-i/art4.html
- Overview of art. 4 after the Jobs Act: https://www.pmi.it/impresa/normativa/103909/controllo-a-distanza-dei-lavoratori.html and https://ntplusdiritto.ilsole24ore.com/art/i-controlli-datori-lavoro-seguito-job-act-AEoyhsp
- Garante on facial recognition for attendance (Feb 2024): https://www.dirittobancario.it/art/controllo-presenze-no-al-riconoscimento-facciale-dei-lavoratori and https://www.cybersecurity360.it/news/riconoscimento-facciale-sul-posto-di-lavoro-il-garante-privacy-sanziona-cinque-societa-ecco-perche/
- WP29 Opinion 2/2017, data processing at work: https://gdpr-text.com/en/guidelines/dataprocessingatwork/
- AEPD, Wi-Fi tracking guidance: https://www.aepd.es/guides/wi-fi-tracking-technologies-guidance-for-data-controllers.pdf

Not verified by me: the exact EDPB wording on consent in employment, WP248 DPIA criteria, whether art. 4 applies to PhD students and research fellows, Android 12 non-persistent MAC cases, and the iPhone background NFC and Web Bluetooth statements (general knowledge).

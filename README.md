# Katana vs Giants

A browser-based first-person game with arena waves, open-world exploration, touch controls, and peer-to-peer multiplayer.

## Play

The [GitHub Pages site](https://serhatemincakar-lab.github.io/katana-vs-giants/) is deployed from the `main` branch by the included Actions workflow. It becomes available after the first deployment finishes.

Choose **Host normal mode** or **Host open world** to create a room and get a six-digit code. Share it with up to six friends; they enter the code under **Play together** and choose **Join**. Players spawn near one another and see brightly colored, labeled avatars. In open world, the host owns world progression, monsters, and the one dragon; guests receive the same world and enemy state.

The game itself is hosted as a static site; multiplayer uses the locally bundled PeerJS client (with a jsDelivr fallback if the bundle cannot load), PeerJS Cloud signaling over secure WebSockets, and WebRTC data channels. These connections are peer-to-peer and do not require accounts. PeerJS is MIT-licensed; see `vendor/PEERJS-LICENSE.txt`.

## School networks

The game is designed for current desktop and mobile browsers and does not require installation. Multiplayer requires access to the PeerJS signaling service at `0.peerjs.com` and WebRTC peer connections. A school firewall, proxy, or device policy may block one of these; no static website can override those network restrictions. If the room cannot connect, single-player remains available.

## Controls

- **Desktop:** WASD to move, drag the mouse to look, click to slash, Space to jump, Shift to sprint.
- **Touch:** left stick to move, drag to look, and on-screen buttons to jump and slash.
- **Open world:** press **M** or use the map button to view the map.
- **Tamed dragon:** press **E** nearby to mount or dismount. WASD flies, Space rises, and Shift dives. Click or **F** breathes fire; **1** claws and **2** tail-sweeps. Touch players get dragon attack buttons on screen.
- **Dragon Slayer:** find and defeat this sixth open-world boss, then press **E** near the Ring and black-red katana drops to collect them. The Ring tames the dragon when used nearby; defeating the dragon also tames it. The katana triples blade damage and unlocks **G** (or the on-screen button) to summon a fire dragon for four seconds; its cooldown is 75 seconds.
- **Boss health:** active boss health bars appear below the player health display. Other powers have longer cooldowns than before.

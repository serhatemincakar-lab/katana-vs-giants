# Katana vs Giants

A browser-based first-person game with arena waves, open-world exploration, touch controls, and peer-to-peer multiplayer.

## Play

The [GitHub Pages site](https://serhatemincakar-lab.github.io/katana-vs-giants/) is deployed from the `main` branch by the included Actions workflow. It becomes available after the first deployment finishes.

Choose **Host normal mode** or **Host open world** to create a room. Share the displayed room code with up to six friends. Other players enter that code under **Play together** and choose **Join**. The host chooses the game mode and controls the shared enemy and open-world progression state.

The game itself is hosted as a static site; multiplayer uses PeerJS signaling and WebRTC data channels. These connections are peer-to-peer and do not require accounts. The PeerJS client is loaded from jsDelivr when multiplayer is used.

## School networks

The game is designed for current desktop and mobile browsers and does not require installation. Multiplayer requires access to jsDelivr, the PeerJS signaling service, and WebRTC peer connections. A school firewall, proxy, or device policy may block one of these; no static website can override those network restrictions. If the room cannot connect, single-player remains available.

## Controls

- **Desktop:** WASD to move, mouse to look, click to slash, Space to jump, Shift to sprint.
- **Touch:** left stick to move, drag to look, and on-screen buttons to jump and slash.
- **Open world:** press **M** or use the map button to view the map.

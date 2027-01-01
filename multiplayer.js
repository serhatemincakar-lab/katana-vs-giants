(() => {
  const peerScripts = [
    '/katana-vs-giants/vendor/peerjs-1.5.5.min.js?v=1.5.5',
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js'
  ];
  const menu = document.getElementById('menu');
  const panel = document.createElement('section');
  panel.id = 'multiplayer';
  panel.innerHTML = `
    <h2>Play together</h2>
    <div class="net-hosts">
      <button id="host-normal" type="button">Host normal mode</button>
      <button id="host-open" type="button">Host open world</button>
    </div>
    <div class="net-join">
      <input id="room-code" type="text" autocomplete="off" autocapitalize="off"
        spellcheck="false" maxlength="80" placeholder="Host's room code" aria-label="Host's room code">
      <button id="join-room" type="button">Join</button>
    </div>
    <p id="net-status" role="status" aria-live="polite">Host a room or enter a friend's code.</p>
    <p class="net-note">Uses PeerJS and WebRTC. School network filters may block multiplayer connections.</p>`;
  const styles = document.createElement('style');
  styles.textContent = `
    #multiplayer{width:min(560px,92vw);box-sizing:border-box;padding:12px 14px;border:1px solid #eee6d366;border-radius:12px;background:#101329cc}
    #multiplayer h2{margin:0 0 8px;font-size:22px}
    .net-hosts,.net-join{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:8px 0}
    #multiplayer button{font-size:16px;padding:8px 14px;border-radius:6px}
    #room-code{box-sizing:border-box;width:min(290px,62vw);min-height:42px;padding:8px 10px;border:1px solid #eee6d3;background:#171a35;color:#eee6d3;font:inherit;font-size:16px;user-select:text}
    #net-status{min-height:1.4em;font-size:14px;overflow-wrap:anywhere}
    .net-note{font-size:12px;opacity:.8}
    #net-badge{position:fixed;z-index:8;left:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));max-width:min(90vw,540px);padding:8px 10px;border:1px solid #eee6d399;border-radius:8px;background:#171a35e8;font-size:14px;overflow-wrap:anywhere}
    #net-badge button{font-size:13px;padding:4px 9px;margin-left:6px}
    @media(max-height:500px){#multiplayer{padding:7px}.net-note{display:none}#multiplayer h2{font-size:18px}}
  `;
  document.head.appendChild(styles);
  const warn = document.getElementById('warn');
  menu.insertBefore(panel, warn);

  const status = document.getElementById('net-status');
  let peer = null;
  let hostConnection = null;
  let isHost = false;
  let roomId = '';
  let localId = '';
  let nextMonsterId = 0;
  let stateTimer = null;
  let peerLoad = null;
  let endedSent = false;
  const connections = new Map();
  const remotePlayers = new Map();
  const avatarObjects = new Map();
  const baseSpawn = spawn;
  const baseStrike = strike;
  const baseSlash = slash;
  const baseAirCut = airCut;
  const baseShock = shock;
  const baseTitanSlash = titanSlash;
  let suppressNetwork = false;

  function setStatus(message) {
    status.textContent = message;
  }

  function loadPeerJS() {
    if (window.Peer) return Promise.resolve();
    if (peerLoad) return peerLoad;
    const loadScript = index => new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = peerScripts[index];
      script.async = true;
      const fallback = () => {
        script.remove();
        if (index + 1 < peerScripts.length) loadScript(index + 1).then(resolve, reject);
        else reject(new Error('PeerJS client failed to load from the bundled file and jsDelivr'));
      };
      script.onload = () => window.Peer ? resolve() : fallback();
      script.onerror = fallback;
      document.head.appendChild(script);
    });
    peerLoad = loadScript(0);
    return peerLoad;
  }

  function active() {
    return Boolean(peer && peer.open && !peer.destroyed);
  }

  function displayBadge(text) {
    let badge = document.getElementById('net-badge');
    if (!badge) {
      badge = document.createElement('div');
      badge.id = 'net-badge';
      document.body.appendChild(badge);
    }
    badge.replaceChildren(document.createTextNode(text));
    if (isHost && roomId) {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = 'Copy code';
      copy.addEventListener('click', copyRoomCode);
      badge.appendChild(copy);
    }
    const leave = document.createElement('button');
    leave.type = 'button';
    leave.textContent = 'Leave room';
    leave.addEventListener('click', stopNetwork);
    badge.appendChild(leave);
  }

  async function copyRoomCode() {
    try {
      await navigator.clipboard.writeText(roomId);
      setStatus('Room code copied: ' + roomId);
    } catch (error) {
      const input = document.getElementById('room-code');
      input.value = roomId;
      input.focus();
      input.select();
      setStatus('Select and copy the highlighted room code.');
    }
  }

  function startHost(mode) {
    if (peer) stopNetwork();
    const selectedMode = over ? mode : Boolean(open);
    go(selectedMode);
    isHost = true;
    roomId = '';
    localId = '';
    endedSent = false;
    setStatus(selectedMode === mode ? 'Starting the room…' : 'Hosting the current game mode…');
    displayBadge('Starting multiplayer room…');
    loadPeerJS().then(() => {
      peer = new window.Peer(undefined, {
        host: '0.peerjs.com',
        port: 443,
        path: '/',
        secure: true,
        debug: 0
      });
      watchPeer();
      peer.on('open', id => {
        localId = id;
        roomId = id;
        setStatus('Share this room code with your friends: ' + id);
        displayBadge('Room code: ' + id);
      });
      peer.on('connection', connection => attachConnection(connection, true));
    }).catch(error => {
      peerLoad = null;
      isHost = false;
      setStatus('Could not load the PeerJS client: ' + error.message + '.');
      displayBadge('PeerJS client unavailable');
    });
  }

  function startJoin() {
    const code = document.getElementById('room-code').value.trim();
    if (!code) {
      setStatus('Enter the host’s room code first.');
      return;
    }
    if (peer) stopNetwork();
    isHost = false;
    roomId = code;
    localId = '';
    setStatus('Connecting to room…');
    loadPeerJS().then(() => {
      peer = new window.Peer(undefined, {
        host: '0.peerjs.com',
        port: 443,
        path: '/',
        secure: true,
        debug: 0
      });
      watchPeer();
      peer.on('open', id => {
        localId = id;
        hostConnection = peer.connect(code, { reliable: true });
        attachConnection(hostConnection, false);
      });
    }).catch(error => {
      peerLoad = null;
      setStatus('Could not load the PeerJS client: ' + error.message + '.');
    });
  }

  function watchPeer() {
    peer.on('error', error => {
      const detail = error.type || error.message || 'unknown error';
      const message = localId
        ? 'Multiplayer connection error (' + detail + '). Check that the host is online and the room code is correct.'
        : 'Cannot reach PeerJS Cloud at 0.peerjs.com (' + detail + '). This network may block multiplayer.';
      setStatus(message);
      displayBadge(localId ? 'Multiplayer connection error' : 'Multiplayer unavailable: check network access');
    });
    peer.on('disconnected', () => {
      if (!localId) {
        setStatus('Cannot reach PeerJS Cloud at 0.peerjs.com. Try again on a network that permits WebSockets.');
        displayBadge('Multiplayer unavailable: PeerJS Cloud unreachable');
      } else {
        setStatus('PeerJS signaling disconnected. Existing peer connections may continue.');
        displayBadge('Multiplayer signaling disconnected');
      }
    });
  }

  function attachConnection(connection, hostSide) {
    connection.on('open', () => {
      if (hostSide) {
        if (connections.size >= 6) {
          connection.close();
          return;
        }
        connections.set(connection.peer, connection);
        connection.send({ type: 'welcome', open: Boolean(open), host: peer.id });
        setStatus('Room ready. Connected players: ' + connections.size);
      } else {
        hostConnection = connection;
        setStatus('Connected. Waiting for the host to start the game…');
      }
    });
    connection.on('data', data => receive(connection, data));
    connection.on('close', () => {
      connections.delete(connection.peer);
      removeRemotePlayer(connection.peer);
      if (hostSide) setStatus('A player left. Connected players: ' + connections.size);
      else setStatus('The host connection closed.');
    });
    connection.on('error', error => {
      setStatus('Connection failed: ' + (error.type || error.message || 'unknown error'));
    });
  }

  function sendToHost(message) {
    if (hostConnection && hostConnection.open) hostConnection.send(message);
  }

  function broadcast(message, except = '') {
    for (const [id, connection] of connections) {
      if (id !== except && connection.open) connection.send(message);
    }
  }

  function sendAction(action) {
    if (suppressNetwork || !active()) return;
    action.player = localId;
    if (isHost) broadcast({ type: 'action', action });
    else sendToHost({ type: 'action', action });
  }

  function receive(connection, data) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'welcome' && !isHost) {
      open = Boolean(data.open);
      go(open);
      displayBadge('Joined room: ' + roomId);
      setStatus('Connected. Click the game to capture the mouse.');
      return;
    }
    if (data.type === 'player' && isHost) {
      if (typeof data.id === 'string' && data.id !== peer.id) {
        remotePlayers.set(data.id, data);
        updateRemotePlayer(data);
      }
      return;
    }
    if (data.type === 'action') {
      if (isHost) {
        applyAction(data.action);
        broadcast(data, connection.peer);
      } else {
        applyAction(data.action);
      }
      return;
    }
    if (data.type === 'state' && !isHost) applyHostState(data);
    if (data.type === 'round-ended' && !isHost) {
      over = true;
      menu('The host ended the round', 'The shared game has ended.', 'Return to menu');
      setStatus('The host ended the round.');
    }
  }

  function typeOf(monster) {
    return Object.keys(TYPES).find(key => TYPES[key] === monster.t);
  }

  function getPlayerState() {
    return {
      id: localId,
      x: pos.x,
      y,
      z: pos.z,
      yaw,
      name: isHost ? 'Host' : 'Player'
    };
  }

  function sendState() {
    if (!active()) return;
    if (!isHost) {
      if (run) sendToHost({ type: 'player', ...getPlayerState() });
      return;
    }
    if (!run) {
      if (over && !endedSent) {
        broadcast({ type: 'round-ended' });
        endedSent = true;
      }
      return;
    }
    endedSent = false;
    const players = [getPlayerState(), ...remotePlayers.values()];
    broadcast({
      type: 'state',
      open: Boolean(open),
      wave,
      score,
      beaten,
      players,
      sites: sites.map(site => ({
        on: site.on,
        done: site.done,
        list: site.list ? site.list.slice() : null
      })),
      enemies: mons.map(monster => ({
        id: monster.netId,
        kind: typeOf(monster),
        x: monster.o.position.x,
        z: monster.o.position.z,
        yaw: monster.o.rotation.y,
        hp: monster.hp,
        max: monster.max
      })),
      titan: colo ? {
        x: colo.g.position.x,
        z: colo.g.position.z,
        yaw: colo.g.rotation.y,
        hp: colo.hp,
        on: colo.on,
        h: colo.h,
        to: colo.to,
        time: colo.time,
        die: colo.die
      } : null
    });
  }

  function updateRemotePlayer(player) {
    if (!player || player.id === localId || !Number.isFinite(player.x) || !Number.isFinite(player.z)) return;
    remotePlayers.set(player.id, player);
    let avatar = avatarObjects.get(player.id);
    if (!avatar) {
      avatar = createAvatar(player);
      avatarObjects.set(player.id, avatar);
    }
    avatar.position.set(player.x, Math.max(0, player.y || 0), player.z);
    avatar.rotation.y = player.yaw || 0;
  }

  function createAvatar(player) {
    const group = new THREE.Group();
    let color = 0x55c9e8;
    for (let i = 0; i < player.id.length; i++) color = (color * 33 + player.id.charCodeAt(i)) & 0xffffff;
    const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.18 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.3, 0.9, 8), material);
    body.position.y = 0.85;
    group.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 9, 7), material);
    head.position.y = 1.55;
    group.add(head);
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.8, 0.07),
      new THREE.MeshStandardMaterial({ color: 0xe9e1d1, emissive: 0x777777 })
    );
    blade.position.set(0.35, 1, -0.15);
    blade.rotation.z = -0.45;
    group.add(blade);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    context.fillStyle = '#171a35dd';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#eee6d3';
    context.font = 'bold 28px sans-serif';
    context.textAlign = 'center';
    context.fillText(player.name || 'Player', 128, 42);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true }));
    label.position.y = 2.05;
    label.scale.set(1.7, 0.43, 1);
    group.add(label);
    S.add(group);
    return group;
  }

  function removeRemotePlayer(id) {
    const avatar = avatarObjects.get(id);
    if (avatar) {
      S.remove(avatar);
      avatar.traverse(object => {
        if (object.isMesh || object.isSprite) {
          object.geometry?.dispose();
          object.material?.map?.dispose();
          object.material?.dispose();
        }
      });
    }
    avatarObjects.delete(id);
    remotePlayers.delete(id);
  }

  function removeMonster(monster) {
    S.remove(monster.o);
    S.remove(monster.sh);
    mons.splice(mons.indexOf(monster), 1);
  }

  function applyHostState(state) {
    if (!run) return;
    if (Boolean(state.open) !== Boolean(open)) open = Boolean(state.open);
    wave = state.wave;
    score = state.score;
    if (Number.isFinite(state.beaten)) beaten = state.beaten;
    if (Array.isArray(state.sites)) {
      state.sites.forEach((site, index) => {
        if (!sites[index]) return;
        sites[index].on = Boolean(site.on);
        sites[index].done = Boolean(site.done);
        sites[index].list = Array.isArray(site.list) ? site.list.slice() : null;
      });
    }
    const presentPlayers = new Set((state.players || []).map(player => player.id));
    for (const player of state.players || []) updateRemotePlayer(player);
    for (const id of remotePlayers.keys()) {
      if (!presentPlayers.has(id)) removeRemotePlayer(id);
    }
    const wanted = new Set();
    for (const item of state.enemies || []) {
      if (!Number.isInteger(item.id) || !TYPES[item.kind]) continue;
      wanted.add(item.id);
      let monster = mons.find(candidate => candidate.netId === item.id);
      if (!monster || typeOf(monster) !== item.kind) {
        if (monster) removeMonster(monster);
        baseSpawn(item.kind);
        monster = mons[mons.length - 1];
        monster.netId = item.id;
      }
      monster.o.position.set(item.x, 0, item.z);
      monster.o.rotation.y = item.yaw;
      monster.hp = item.hp;
      monster.max = item.max;
    }
    for (const monster of [...mons]) {
      if (!wanted.has(monster.netId)) removeMonster(monster);
    }
    if (state.titan && !colo) makeTitan();
    if (!state.titan && colo) clearTitan();
    if (state.titan && colo) {
      colo.g.position.set(state.titan.x, 0, state.titan.z);
      colo.g.rotation.y = state.titan.yaw;
      colo.hp = state.titan.hp;
      colo.on = Boolean(state.titan.on);
      colo.h = state.titan.h;
      colo.to = state.titan.to;
      colo.time = state.titan.time;
      colo.die = state.titan.die;
    }
  }

  function applyRemoteSlash(action) {
    if (!colo) return;
    const old = pos.clone();
    const oldYaw = yaw;
    const oldY = y;
    pos.set(action.x, 0, action.z);
    y = action.y || 0;
    yaw = action.yaw || 0;
    baseTitanSlash();
    pos.copy(old);
    yaw = oldYaw;
    y = oldY;
  }

  function applyRemoteAttack(action) {
    const eye = new THREE.Vector3(action.x, action.eyeY, action.z);
    const direction = new THREE.Vector3(action.dx, action.dy, action.dz).normalize();
    const oldYaw = yaw;
    const oldHp = hp;
    const oldIce = buff.ice;
    const oldLeech = buff.leech;
    yaw = action.yaw || 0;
    if (action.ice) buff.ice = 1;
    if (action.leech) buff.leech = 1;
    for (const monster of [...mons]) {
      const p = monster.o.position;
      const dx = p.x - eye.x;
      const dz = p.z - eye.z;
      const distance = Math.hypot(dx, dz) || 1;
      const facing = (dx * direction.x + dz * direction.z) / (distance * Math.hypot(direction.x, direction.z) || 1);
      if (distance > 4 + monster.t.s * 1.6 || (facing < 0.35 && distance > monster.t.s)) continue;
      baseStrike({ m: monster, eye, d: direction });
    }
    yaw = oldYaw;
    hp = oldHp;
    buff.ice = oldIce;
    buff.leech = oldLeech;
  }

  function applyAction(action) {
    if (!action || typeof action !== 'object') return;
    suppressNetwork = true;
    try {
      if (action.kind === 'slash') applyRemoteAttack(action);
      if (action.kind === 'titan') applyRemoteSlash(action);
      if (action.kind === 'air-cut') {
        const monster = mons.find(candidate => candidate.netId === action.id);
        if (monster) {
          baseAirCut(monster, {
            m: { position: new THREE.Vector3(action.mx, action.my, action.mz) },
            d: new THREE.Vector3(action.dx, action.dy, action.dz),
            a: new THREE.Vector3(action.ax, action.ay, action.az),
            hit: new Set()
          });
        }
      }
      if (action.kind === 'shock') {
        const old = pos.clone();
        pos.set(action.x, 0, action.z);
        baseShock();
        pos.copy(old);
      }
    } finally {
      suppressNetwork = false;
    }
  }

  spawn = function (kind) {
    baseSpawn(kind);
    const monster = mons[mons.length - 1];
    monster.netId = ++nextMonsterId;
    return monster;
  };
  strike = function (source) {
    let action;
    if (!source && active() && run) {
      const eye = C.position.clone();
      const direction = C.getWorldDirection(new THREE.Vector3());
      action = {
        kind: 'slash',
        x: eye.x,
        z: eye.z,
        eyeY: eye.y,
        dx: direction.x,
        dy: direction.y,
        dz: direction.z,
        yaw,
        ice: buff.ice > 0,
        leech: buff.leech > 0
      };
    }
    baseStrike(source);
    if (action) sendAction(action);
  };
  slash = function (...args) {
    if (active() && run && colo && (colo.on || behind())) {
      sendAction({ kind: 'titan', x: pos.x, z: pos.z, y, yaw });
    }
    return baseSlash(...args);
  };
  airCut = function (monster, waveEffect) {
    const hadHit = waveEffect.hit.has(monster);
    baseAirCut(monster, waveEffect);
    if (!hadHit && waveEffect.hit.has(monster) && monster.netId !== undefined) {
      const m = waveEffect.m.position;
      sendAction({
        kind: 'air-cut',
        id: monster.netId,
        mx: m.x, my: m.y, mz: m.z,
        dx: waveEffect.d.x, dy: waveEffect.d.y, dz: waveEffect.d.z,
        ax: waveEffect.a.x, ay: waveEffect.a.y, az: waveEffect.a.z
      });
    }
  };
  shock = function (...args) {
    const position = pos.clone();
    const result = baseShock(...args);
    if (active() && run) sendAction({ kind: 'shock', x: position.x, z: position.z });
    return result;
  };

  document.getElementById('host-normal').addEventListener('click', () => startHost(false));
  document.getElementById('host-open').addEventListener('click', () => startHost(true));
  document.getElementById('join-room').addEventListener('click', startJoin);
  document.getElementById('room-code').addEventListener('keydown', event => {
    if (event.key === 'Enter') startJoin();
  });

  function stopNetwork() {
    if (stateTimer) clearInterval(stateTimer);
    stateTimer = null;
    for (const connection of connections.values()) connection.close();
    connections.clear();
    if (hostConnection) hostConnection.close();
    hostConnection = null;
    if (peer && !peer.destroyed) peer.destroy();
    peer = null;
    isHost = false;
    roomId = '';
    localId = '';
    for (const id of [...avatarObjects.keys()]) removeRemotePlayer(id);
    document.getElementById('net-badge')?.remove();
    setStatus('Left multiplayer. The game continues in single-player mode.');
  }

  stateTimer = setInterval(sendState, 100);
})();

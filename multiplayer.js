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
      <input id="room-code" type="text" inputmode="numeric" pattern="[0-9]{6}" autocomplete="off"
        autocapitalize="off" spellcheck="false" maxlength="6" placeholder="6-digit room code"
        aria-label="Six-digit room code">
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
  let hostPeerAttempts = 0;
  let hostAttemptToken = 0;
  let hostRetryTimer = null;
  let signalingConnected = false;
  let nextMonsterId = 0;
  let stateTimer = null;
  let peerLoad = null;
  let endedSent = false;
  const connections = new Map();
  const remotePlayers = new Map();
  window.multiplayerGetRideInput = id => remotePlayers.get(id)?.rideInput || null;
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

  function makeRoomCode() {
    const bytes = new Uint32Array(1);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
      return String(100000 + (bytes[0] % 900000));
    }
    return String(100000 + Math.floor(Math.random() * 900000));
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
    window.multiplayerIsGuest = false;
    isHost = true;
    roomId = '';
    localId = '';
    hostPeerAttempts = 0;
    signalingConnected = false;
    endedSent = false;
    roomId = makeRoomCode();
    hostAttemptToken++;
    const attemptToken = hostAttemptToken;
    if (hostRetryTimer) clearTimeout(hostRetryTimer);
    hostRetryTimer = null;
    setStatus(selectedMode === mode ? 'Starting a six-digit room…' : 'Hosting the current game mode…');
    displayBadge('Starting multiplayer room…');
    loadPeerJS().then(() => {
      createHostPeer(attemptToken);
    }).catch(error => {
      peerLoad = null;
      isHost = false;
      setStatus('Could not load the PeerJS client: ' + error.message + '.');
      displayBadge('PeerJS client unavailable');
    });
  }

  function createHostPeer(attemptToken) {
    if (!isHost || attemptToken !== hostAttemptToken) return;
    hostPeerAttempts++;
    const code = roomId;
    peer = new window.Peer(code, {
      host: '0.peerjs.com',
      port: 443,
      path: '/',
      secure: true,
      debug: 0
    });
    watchPeer(() => {
      if (hostPeerAttempts >= 8) {
        setStatus('Could not reserve a room code. Please try hosting again.');
        displayBadge('Could not create room');
        return;
      }
      peer.destroy();
      peer = null;
      localId = '';
      roomId = makeRoomCode();
      setStatus('Room code in use; choosing another…');
      hostRetryTimer = setTimeout(() => createHostPeer(attemptToken), 100);
    });
    peer.on('open', id => {
      if (id !== code) {
        setStatus('PeerJS assigned a different room code. Please try again.');
        displayBadge('Could not create six-digit room');
        return;
      }
      localId = id;
      window.multiplayerLocalId = id;
      signalingConnected = true;
      setStatus('Share this six-digit room code with your friends: ' + id);
      displayBadge('Room code: ' + id);
    });
    peer.on('connection', connection => attachConnection(connection, true));
  }

  function startJoin() {
    const code = document.getElementById('room-code').value.trim();
    if (!/^\d{6}$/.test(code)) {
      setStatus('Enter the host’s six-digit room code.');
      return;
    }
    if (peer) stopNetwork();
    isHost = false;
    roomId = code;
    localId = '';
    signalingConnected = false;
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
        window.multiplayerLocalId = id;
        signalingConnected = true;
        hostConnection = peer.connect(code, { reliable: true });
        attachConnection(hostConnection, false);
      });
    }).catch(error => {
      peerLoad = null;
      setStatus('Could not load the PeerJS client: ' + error.message + '.');
    });
  }

  function watchPeer(onUnavailableId) {
    const watchedPeer = peer;
    watchedPeer.on('error', error => {
      if (watchedPeer !== peer) return;
      if (error.type === 'unavailable-id' && onUnavailableId) {
        onUnavailableId();
        return;
      }
      const detail = error.type || error.message || 'unknown error';
      const message = signalingConnected
        ? 'Multiplayer connection error (' + detail + '). Check that the host is online and the room code is correct.'
        : 'Cannot reach PeerJS Cloud at 0.peerjs.com (' + detail + '). This network may block multiplayer.';
      setStatus(message);
      displayBadge(signalingConnected ? 'Multiplayer connection error' : 'Multiplayer unavailable: check network access');
    });
    watchedPeer.on('disconnected', () => {
      if (watchedPeer !== peer) return;
      if (!signalingConnected) {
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
        const distance = 4 + connections.size * 2;
        const guestX = pos.x + Math.sin(yaw) * distance;
        const guestZ = pos.z - Math.cos(yaw) * distance;
        connection.send({
          type: 'welcome',
          open: Boolean(open),
          host: peer.id,
          spawn: {
            x: guestX,
            y: 0,
            z: guestZ,
            yaw: Math.atan2(pos.x - guestX, -(pos.z - guestZ))
          }
        });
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
      if (isHost && dr && dr.rider === connection.peer) dr.rider = null;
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
  window.sendDragonNetworkAction = action => sendAction(action);

  function receive(connection, data) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'welcome' && !isHost) {
      open = Boolean(data.open);
      window.multiplayerIsGuest = true;
      go(open);
      if (data.spawn && Number.isFinite(data.spawn.x) && Number.isFinite(data.spawn.z)) {
        pos.set(data.spawn.x, 0, data.spawn.z);
        yaw = Number.isFinite(data.spawn.yaw) ? data.spawn.yaw : 0;
      }
      displayBadge('Joined room: ' + roomId);
      setStatus('Connected — other players appear nearby. Drag to look around.');
      return;
    }
    if (data.type === 'player' && isHost) {
      if (typeof data.id === 'string' && data.id !== peer.id) {
        remotePlayers.set(data.id, data);
        if (dr && dr.state === 'tame') {
          if (data.ridingDragon && (!dr.rider || dr.rider === data.id)) dr.rider = data.id;
          else if (!data.ridingDragon && dr.rider === data.id) dr.rider = null;
        }
        updateRemotePlayer(data);
      }
      return;
    }
    if (data.type === 'action') {
      if (isHost && data.action) data.action.player = connection.peer;
      if (isHost) {
        if (applyAction(data.action) === false) return;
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
      name: isHost ? 'Host' : 'Player ' + localId.slice(-4),
      ridingDragon,
      rideInput: {
        forward: (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + move.y,
        turn: (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + move.x,
        vertical: (keys.Space ? 1 : 0) - (keys.ShiftLeft ? 1 : 0)
      }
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
      ringOwned,
      specialKatana,
      ringDrop,
      katanaDrop,
      fireCooldown,
      fireDragon: fireDragon ? {
        remaining: fireDragon.remaining,
        angle: fireDragon.angle,
        x: fireDragon.x,
        z: fireDragon.z,
        owner: fireDragon.owner
      } : null,
      players,
      sites: sites.map(site => ({
        on: site.on,
        done: site.done,
        list: site.list ? site.list.slice() : null
      })),
      dragon: dr ? {
        x: dr.o.position.x,
        y: dr.o.position.y,
        z: dr.o.position.z,
        yaw: dr.o.rotation.y,
        state: dr.state,
        rider: dr.rider || null,
        hp: dr.hp,
        atk: dr.atk,
        t: dr.t,
        cool: dr.cool,
        neck: dr.neck.map(part => [part.rotation.x, part.rotation.y, part.rotation.z]),
        tail: dr.tail.map(part => [part.rotation.x, part.rotation.y, part.rotation.z]),
        legs: dr.legs.map(part => [part.rotation.x, part.rotation.y, part.rotation.z]),
        wings: dr.wings.map(part => [part.rotation.x, part.rotation.y, part.rotation.z]),
        jaw: [dr.jaw.rotation.x, dr.jaw.rotation.y, dr.jaw.rotation.z]
      } : null,
      enemies: mons.map(monster => ({
        id: monster.netId,
        kind: typeOf(monster),
        x: monster.o.position.x,
        z: monster.o.position.z,
        yaw: monster.o.rotation.y,
        hp: monster.hp,
        max: monster.max,
        awake: Boolean(monster.awake)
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
        die: colo.die,
        max: colo.max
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
    let hash = 0;
    for (let i = 0; i < player.id.length; i++) hash = (hash * 33 + player.id.charCodeAt(i)) >>> 0;
    const colors = [0x34d8ff, 0xffc857, 0xff4ca0, 0x91f56b, 0xc49bff, 0xff7659];
    const color = colors[hash % colors.length];
    group.userData.multiplayerPlayer = player.id;
    const material = new THREE.MeshBasicMaterial({ color });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.3, 0.9, 8), material);
    body.position.y = 0.85;
    group.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 9, 7), material);
    head.position.y = 1.55;
    group.add(head);
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.8, 0.07),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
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
    ringOwned = Boolean(state.ringOwned);
    setSpecialKatana(Boolean(state.specialKatana));
    if (Number.isFinite(state.fireCooldown)) fireCooldown = state.fireCooldown;
    setLoot('ring', state.ringDrop || null);
    setLoot('katana', state.katanaDrop || null);
    if (state.fireDragon) {
      if (!fireDragon) fireDragon = { o: makeFireDragonVisual(), remaining: state.fireDragon.remaining, angle: state.fireDragon.angle, tick: 0, x: state.fireDragon.x, z: state.fireDragon.z, owner: state.fireDragon.owner };
      else Object.assign(fireDragon, { remaining: state.fireDragon.remaining, angle: state.fireDragon.angle, x: state.fireDragon.x, z: state.fireDragon.z, owner: state.fireDragon.owner });
    } else if (fireDragon) {
      drop(fireDragon.o);
      fireDragon = null;
    }
    if (Array.isArray(state.sites)) {
      state.sites.forEach((site, index) => {
        if (!sites[index]) return;
        sites[index].on = Boolean(site.on);
        sites[index].done = Boolean(site.done);
        sites[index].list = Array.isArray(site.list) ? site.list.slice() : null;
      });
      for (const beacon of beacons) {
        const site = sites.find(candidate => candidate.name === beacon.userData.n);
        if (site) beacon.visible = !site.done;
      }
    }
    if (state.dragon && !dr) dr = makeDragon();
    if (!state.dragon && dr) {
      clearDragon();
      ridingDragon = false;
    }
    if (state.dragon && dr) {
      const dragon = state.dragon;
      dr.rider = dragon.rider || null;
      ridingDragon = dragon.rider === localId;
      dr.o.position.set(dragon.x, dragon.y, dragon.z);
      dr.o.rotation.y = dragon.yaw;
      dr.state = dragon.state;
      dr.hp = dragon.hp;
      dr.atk = dragon.atk;
      dr.t = dragon.t;
      dr.cool = dragon.cool;
      const setRotations = (parts, rotations) => {
        if (!Array.isArray(rotations)) return;
        parts.forEach((part, index) => {
          const rotation = rotations[index];
          if (Array.isArray(rotation)) part.rotation.set(rotation[0], rotation[1], rotation[2]);
        });
      };
      setRotations(dr.neck, dragon.neck);
      setRotations(dr.tail, dragon.tail);
      setRotations(dr.legs, dragon.legs);
      setRotations(dr.wings, dragon.wings);
      if (Array.isArray(dragon.jaw)) dr.jaw.rotation.set(...dragon.jaw);
      if (dragon.atk === 'fire' && dragon.t > 0.9 && dragon.t < 2.8) breathe();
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
      monster.awake = item.awake;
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
      colo.max = state.titan.max || colo.max;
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
    if (isHost && open && dr) {
      const oldPosition = pos.clone();
      const oldY = y;
      const oldYaw = yaw;
      const oldRotation = C.rotation.clone();
      pos.set(action.x, 0, action.z);
      y = action.y || 0;
      yaw = action.yaw || 0;
      C.rotation.set(Math.asin(Math.max(-1, Math.min(1, direction.y))), yaw, 0);
      dragonHit(5 * (specialKatana ? 3 : 1), false);
      pos.copy(oldPosition);
      y = oldY;
      yaw = oldYaw;
      C.rotation.copy(oldRotation);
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
      if (action.kind === 'dragon-ride' && dr && dr.state === 'tame') {
        if (action.riding && (!dr.rider || dr.rider === action.player)) dr.rider = action.player;
        else if (!action.riding && dr.rider === action.player) dr.rider = null;
        if (action.player === localId) ridingDragon = Boolean(action.riding && dr.rider === localId);
      }
      if (action.kind === 'dragon-attack' && dr && dr.state === 'tame' &&
          dr.rider === action.player && ['fire', 'claw', 'tail'].includes(action.attack)) {
        dr.atk = action.attack;
        dr.t = 0;
        dr.hit = false;
        dr.cool = action.attack === 'fire' ? 12 : 8;
      }
      if (['pickup-ring', 'pickup-katana', 'ring-tame', 'fire-dragon'].includes(action.kind)) {
        const player = action.player === localId ? { x: pos.x, z: pos.z } : remotePlayers.get(action.player);
        if (isHost) {
          if (!player) return false;
          if (action.kind === 'pickup-ring') {
            if (!ringDrop || Math.hypot(player.x - ringDrop.x, player.z - ringDrop.z) >= 5) return false;
            ringOwned = true;
            setLoot('ring', null);
          } else if (action.kind === 'pickup-katana') {
            if (!katanaDrop || Math.hypot(player.x - katanaDrop.x, player.z - katanaDrop.z) >= 5) return false;
            setLoot('katana', null);
            setSpecialKatana(true);
          } else if (action.kind === 'ring-tame') {
            if (!ringOwned || !dr || dr.state === 'tame' || Math.hypot(player.x - dr.o.position.x, player.z - dr.o.position.z) >= 28) return false;
            ringOwned = false;
            dr.state = 'tame';
            dr.hp = DMAX;
            dr.atk = null;
            dr.cool = 2;
          } else {
            if (!specialKatana || fireCooldown > 0 || fireDragon) return false;
            action.x = player.x;
            action.z = player.z;
            startFireDragon(player.x, player.z, action.player);
          }
        } else if (action.kind === 'pickup-ring') {
          ringOwned = true;
          setLoot('ring', null);
        } else if (action.kind === 'pickup-katana') {
          setLoot('katana', null);
          setSpecialKatana(true);
        } else if (action.kind === 'ring-tame') {
          ringOwned = false;
          if (dr) { dr.state = 'tame'; dr.hp = DMAX; dr.atk = null; dr.cool = 2; }
        } else if (action.kind === 'fire-dragon' && specialKatana) {
          startFireDragon(action.x, action.z, action.player);
        }
      }
    } finally {
      suppressNetwork = false;
    }
    return true;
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
  document.getElementById('room-code').addEventListener('input', event => {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, 6);
  });

  function stopNetwork() {
    hostAttemptToken++;
    if (hostRetryTimer) clearTimeout(hostRetryTimer);
    hostRetryTimer = null;
    if (stateTimer) clearInterval(stateTimer);
    stateTimer = null;
    for (const connection of connections.values()) connection.close();
    connections.clear();
    if (hostConnection) hostConnection.close();
    hostConnection = null;
    if (peer && !peer.destroyed) peer.destroy();
    peer = null;
    isHost = false;
    if (dr && dr.rider === localId) dr.rider = null;
    ridingDragon = false;
    window.multiplayerIsGuest = false;
    window.multiplayerLocalId = '';
    window.sendDragonNetworkAction = null;
    roomId = '';
    localId = '';
    signalingConnected = false;
    for (const id of [...avatarObjects.keys()]) removeRemotePlayer(id);
    document.getElementById('net-badge')?.remove();
    setStatus('Left multiplayer. The game continues in single-player mode.');
  }

  stateTimer = setInterval(sendState, 100);
})();

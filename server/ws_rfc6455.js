// Zero-dependency RFC-6455 WebSocket server implementation for Node.js 20-26+.
// Handles arbitrarily large JSON frames (SDP offers/answers, ICE batches, L3 micro-pages),
// fragmented frames, ping/pong keepalive, and clean socket lifecycle without npm bloat.

const crypto = require('crypto');
const EventEmitter = require('events');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class WsConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.id = crypto.randomUUID();
    this.isAlive = true;
    this.closed = false;
    this._buf = Buffer.alloc(0);
    this._fragments = [];

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._onClose());
    socket.on('end', () => this._onClose());
    socket.on('error', () => this._onClose());
  }

  sendText(str) {
    if (this.closed) return;
    const payload = Buffer.from(String(str), 'utf8');
    this._sendFrame(0x01, payload);
  }

  sendJson(obj) {
    this.sendText(JSON.stringify(obj));
  }

  ping() {
    if (!this.closed) this._sendFrame(0x09, Buffer.alloc(0));
  }

  close() {
    if (this.closed) return;
    this._sendFrame(0x08, Buffer.alloc(0));
    this.closed = true;
    try { this.socket.end(); } catch { /* ignore */ }
  }

  _sendFrame(opcode, payload) {
    if (this.closed || !this.socket.writable) return;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, payload]));
    } catch {
      this._onClose();
    }
  }

  _onData(chunk) {
    this._buf = Buffer.concat([this._buf, chunk]);
    while (this._buf.length >= 2) {
      const b0 = this._buf[0];
      const b1 = this._buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (this._buf.length < 4) return;
        len = this._buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this._buf.length < 10) return;
        const bigLen = this._buf.readBigUInt64BE(2);
        if (bigLen > BigInt(8 * 1024 * 1024)) {
          this.close();
          return;
        }
        len = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this._buf.length < offset + maskLen + len) return;

      let payload;
      if (masked) {
        const mask = this._buf.subarray(offset, offset + 4);
        const raw = this._buf.subarray(offset + 4, offset + 4 + len);
        payload = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) payload[i] = raw[i] ^ mask[i & 3];
      } else {
        payload = Buffer.from(this._buf.subarray(offset, offset + len));
      }

      this._buf = this._buf.subarray(offset + maskLen + len);
      this.isAlive = true;

      if (opcode === 0x08) {
        this.close();
        return;
      } else if (opcode === 0x09) {
        this._sendFrame(0x0a, payload); // Pong
      } else if (opcode === 0x0a) {
        this.isAlive = true;
      } else if (opcode === 0x01 || opcode === 0x00) {
        this._fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(this._fragments).toString('utf8');
          this._fragments = [];
          this.emit('message', full);
        }
      }
    }
  }

  _onClose() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }
}

function attachWebSocketServer(httpServer, pathPrefix, onConnection) {
  const clients = new Set();

  httpServer.on('upgrade', (req, socket) => {
    const urlPath = String(req.url || '').split('?')[0];
    if (pathPrefix && urlPath !== pathPrefix) {
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ];
    socket.write(headers.join('\r\n'));

    const ws = new WsConnection(socket);
    clients.add(ws);
    ws.on('close', () => clients.delete(ws));
    onConnection(ws, req);
  });

  const timer = setInterval(() => {
    for (const ws of clients) {
      if (!ws.isAlive) {
        ws.close();
        clients.delete(ws);
      } else {
        ws.isAlive = false;
        ws.ping();
      }
    }
  }, 25_000);
  if (timer.unref) timer.unref();

  return clients;
}

module.exports = { attachWebSocketServer, WsConnection };

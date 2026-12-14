import ws from 'k6/ws';
import { check } from 'k6';

const WS_BASE_URL = __ENV.NEIRA_WS_URL || 'ws://localhost:8080';
const ACCESS_TOKEN = __ENV.NEIRA_ACCESS_TOKEN || '';

export const options = {
  stages: [
    { duration: '20s', target: 100 },
    { duration: '40s', target: 250 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    ws_connecting: ['p(95)<300'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const url = `${WS_BASE_URL}/socket.io/?EIO=4&transport=websocket`;
  const params = ACCESS_TOKEN
    ? { headers: { Authorization: `Bearer ${ACCESS_TOKEN}` } }
    : {};

  const res = ws.connect(url, params, (socket) => {
    socket.on('open', () => {
      // Engine.IO / Socket.IO v4 namespace connect packet for /ws
      socket.send(
        ACCESS_TOKEN
          ? `40/ws,{"token":"${ACCESS_TOKEN}"}`
          : '40/ws,',
      );
    });

    socket.on('message', (msg) => {
      if (msg === '2') {
        socket.send('3'); // Engine.IO ping -> pong
      }
    });

    socket.setTimeout(() => {
      socket.close();
    }, 5000);
  });

  check(res, {
    'websocket upgraded (101)': (r) => r && r.status === 101,
  });
}

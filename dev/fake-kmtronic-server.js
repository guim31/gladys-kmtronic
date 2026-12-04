// -----------------------------------------------------------------------------
// The fake KMtronic board over real HTTP, for the end-to-end checks in a
// `gladys-test-*` container (see CLAUDE.md, "Tests in Docker"). Not part of
// the image: started with `node dev/fake-kmtronic-server.js` from the
// repository.
//
// KMTRONIC_PORT (80 by default), KMTRONIC_FIXTURE=lan-8-relays|w2cr-2-relays|
// ds18b20-monitor, KMTRONIC_ACCOUNT=user:password (none: open board).
// -----------------------------------------------------------------------------

import http from 'node:http';
import { createFakeBoard, fixture } from '../test/helpers/fakeKmtronic.js';

const account = process.env.KMTRONIC_ACCOUNT;
const fake = createFakeBoard(
  fixture(process.env.KMTRONIC_FIXTURE ?? 'lan-8-relays'),
  account ? [account.split(':')[0], account.split(':').slice(1).join(':')] : undefined,
);

const server = http.createServer((request, response) => {
  const answer = fake.handle(request.url, request.headers);
  response.writeHead(answer.status, {
    'content-type': request.url.startsWith('/status.xml') ? 'text/xml' : 'text/html',
  });
  response.end(answer.body);
  console.log(`${request.method} ${request.url} ${answer.status}`);
});
server.listen(Number(process.env.KMTRONIC_PORT ?? 80), () => console.log('fake KMtronic ready'));

# KMtronic for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration for the
[KMtronic](https://info.kmtronic.com) LAN boards: the network relay boards (LAN
Ethernet IP 1/2/4/8 relays, WEB relays such as the W2CR) and the LAN DS18B20
temperature monitor, over the HTTP interface built into the boards
(`/status.xml`, `/FFxxyy`, Basic authentication).

> **Developed without the hardware: feedback welcome.** Written from the
> KMtronic documentation and the Home Assistant integration, and tested against
> a fake board that follows them.

## What it does

- One device per relay, with its switch, read back from the board after every
  command. Relays wired on NC can be inverted, per relay (the "reverse" option
  of Home Assistant).
- A **pulse** scene action: a relay on for 1 to 3600 seconds, then off again
  (gate, door strike, bell).
- One device per DS18B20 probe of a LAN temperature monitor (°C).
- A dashboard widget (relays, temperatures, a button opening a form to switch
  or pulse a relay), and scene triggers when a board stops answering and
  answers again.
- Local only: no cloud, no account.

## Requirements

- Gladys Assistant 5.2 or later.
- A KMtronic LAN board at a fixed IP address, and the account of its web page
  (`admin` / `admin` by default).

## Installation

In Gladys, open **Integrations → Install from GitHub** and enter
`https://github.com/guim31/gladys-kmtronic`. Then fill in the address and the
account of each board (up to three) in the configuration. The user
documentation is in [`docs/`](docs/en.md) (English, French, German, Spanish).

## Limits

- Developed without the hardware: the behaviour of real boards may differ in
  details (say so on the Gladys forum).
- Up to three boards, LAN boards only (not the USB, RS485 or Modbus ones). The
  digital inputs of some boards are not read.
- The boards give no serial number: the configuration slot (1 to 3) names the
  relays of a board in Gladys.
- The end of a pulse is sent by the integration: the boards have no timer of
  their own.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
node dev/fake-kmtronic-server.js   # a fake board over HTTP, for tests in Docker
```

See [`CLAUDE.md`](CLAUDE.md) for the architecture and the project rules.

## Credits

- The HTTP interface is documented by KMtronic Ltd (W2CR user guide, "Read
  Status xml KMtronic WEB relays", the LAN DS18B20 temperature monitor
  examples).
- The Home Assistant [`kmtronic`](https://www.home-assistant.io/integrations/kmtronic)
  integration and [`pykmtronic`](https://github.com/dgomes/pykmtronic) by Diogo
  Gomes (Apache-2.0 and MIT): the reverse option and the status formats of
  their tests were reused as test fixtures; no code copied.
- Built on [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js)
  and the official JavaScript template.
- The cover uses the KMtronic logo, from [kmtronic.com](https://www.kmtronic.com);
  it belongs to KMtronic Ltd.

Not affiliated with, endorsed by or sponsored by KMtronic Ltd. "KMtronic" is a
trademark of its owner.

## License

[Apache-2.0](LICENSE)

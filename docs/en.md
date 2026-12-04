# KMtronic

Control the relays of your KMtronic LAN boards (LAN Ethernet IP 1, 2, 4 or 8 relays, WEB relays
such as the W2CR) and read the DS18B20 probes of a KMtronic LAN temperature monitor from Gladys, on
your local network, through the HTTP interface built into the boards.

> Developed without the hardware, from the KMtronic documentation and the Home Assistant
> integration: feedback welcome. If something does not behave as described, say so on the Gladys
> forum.

## Overview

- One Gladys device per relay, with its switch. After every command the integration reads the
  board again: the state shown in Gladys is the one of the relay.
- A relay wired on its NC contact can be inverted, so that "on" in Gladys always means "the load is
  powered".
- A **pulse** scene action: switch a relay on for a few seconds, then off again (gate, door strike,
  bell, boiler contact).
- One device per DS18B20 probe of a LAN temperature monitor, with its temperature.
- A dashboard widget with the relays and temperatures of a board, and a button to switch or pulse a
  relay.
- Scene triggers when a board stops answering and answers again.

Everything stays on your local network: no cloud account, no internet access needed.

## Requirements

- Gladys Assistant 5.2 or later.
- A KMtronic LAN board answering `http://<address>/status.xml` (every KMtronic LAN relay board and
  the LAN DS18B20 temperature monitor do).
- The board and Gladys on the same network, the board at a fixed IP address (factory address:
  `192.168.1.199`).

## Configuration

1. Open the web page of the board once in a browser to check its address and its account (factory
   account: `admin` / `admin`; change it in **Authorization Configuration**).
2. In Gladys, open **Integrations → KMtronic → Configuration**. For each board (up to three), enter:
   - its **address**: the IP address (`192.168.1.199`), with a port if you changed it
     (`192.168.1.199:8080`);
   - the **user name** and **password** of its web interface;
   - the **relays wired on NC**, if any (see below).
3. Choose the **refresh interval** (10 seconds by default) and the **language** of the names and
   messages.
4. Save, then click **Test the connection**: one line per board, with its relays and probes.
5. Open the **Discover** tab and add the devices you want.

Keep each board in its slot (board 1, 2 or 3): the boards give no serial number, so the slot names
their relays in Gladys. Moving a board to another slot makes new devices.

## Devices

| Device | Feature     | Unit | Notes                                     |
| ------ | ----------- | ---- | ----------------------------------------- |
| Relay  | Relay       |      | a switch, writable, read back from status |
| Probe  | Temperature | °C   | DS18B20 of a LAN temperature monitor      |

A relay is called `KMtronic relay 3` (`KMtronic 2 relay 3` on the second board), a probe takes the
name given in the temperature monitor. Rename them in Gladys as you like.

A relay switched from elsewhere (the web page of the board, another program) shows in Gladys within
the refresh interval. The temperatures go to Gladys once a minute at most. A probe that gives no
reading (unplugged, or 85 °C, the value of a probe that never measured) sends nothing.

## Relays wired on NC

Each relay has three contacts: COM, NO (closed when the relay is on) and NC (closed when it is off).
When your load is on NC, enter the number of that relay in **relays wired on NC** (`2, 5`, or `all`
for every relay of the board): Gladys then shows it **on** when the load is powered, and the switch
sends the opposite command to the board. This is the "reverse" option of Home Assistant, per relay.

A list that cannot be read (`2,x`) leaves the whole board aside, with a message, rather than
controlling a relay with the wrong logic.

## Pulses

The scene action **Pulse a KMtronic relay** switches a relay on, then off again after the chosen
number of seconds (1 to 3600). The widget button offers the same. Good to know:

- the scene goes on at once, without waiting for the end of the pulse;
- another command on the same relay (the switch, another pulse) replaces the pending end;
- if the board does not answer at the end of the pulse, the integration tries again 5 seconds
  later, then less and less often (every minute at most), until it works or another command on the
  relay replaces it;
- if the integration stops during a pulse (update, restart of Gladys), the relay is switched off at
  once.

The relay boards have no pulse of their own: the end of the pulse is sent by the integration.

## Widget

Add the **KMtronic relays** widget to a dashboard. Its settings:

- **Board**: any device of the board to show (the first board when empty);
- **Show the temperatures**: the probes of the board, four at most;
- **Show the control button**: a button that opens a form to choose a relay, a command (switch on,
  switch off, pulse) and the length of the pulse.

The list shows ten relays at most (the first ten of a larger board).

The widget shows the names you gave the devices in Gladys. It never sends a request to the board: it
shows the last reading.

## Scenes

Triggers:

- **KMtronic board stopped answering**: a board that answered stops answering (power cut, network
  down, unplugged). Variable: the name of the board (`KMtronic`, `KMtronic 2`...). Nothing fires for
  a board already silent when the integration starts.
- **KMtronic board answers again**: the same board answers again, for example after a power cut.
  Its relays may then be in their power-on state: a scene can set them back.

Action **Pulse a KMtronic relay**: see above.

The switch of each relay and the temperature of each probe can also be used in scene conditions and
actions, like any device of Gladys.

## Safety

A relay can drive anything: a gate, a heater, a pump. Every switch of Gladys can be used by the
dashboard, the scenes, and the voice assistants (an "everything off" included). For a gate or a
door strike, prefer the pulse action in a scene to the switch on the dashboard, and do not expose the
relay to a voice assistant.

## Troubleshooting

- **"does not answer"**: check the address and the port, that the board is powered (12 V), and that
  it is on the same network.
- **"wrong user name or password"**: the account of the web page of the board (`admin` / `admin` by
  default).
- **"no KMtronic status page"**: another device answers at this address, or the board is not a
  KMtronic LAN board.
- **"the board did not confirm the new state"**: the board accepted the command but its status page
  shows the old state. Check the 12 V power supply of the relays.
- Set `LOG_LEVEL=debug` on the container for a line per reading.

## Limits

- Developed without the hardware, from the KMtronic documentation: feedback welcome.
- Up to three boards; the KMtronic USB, RS485 and Modbus relay boards are not supported (LAN only).
- The digital inputs of some boards are not read: their status page does not document them.
- HTTP, with the account of the web page: the boards have no encryption (an address typed with
  `https://` is accepted, its certificate is not checked).

## Data and network

- The integration talks only to the board addresses you entered, over HTTP on your local network.
- The user name and password stay in the configuration of Gladys; they are never written to the
  logs. Nothing is stored on disk.
- No cloud, no account, no data leaves your network.

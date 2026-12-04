# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-04

### Added

- KMtronic LAN relay boards (LAN Ethernet IP 1/2/4/8 relays, WEB relays) over
  the local network: one switch per relay, read back from the board after
  every command, up to three boards.
- Relays wired on NC, per relay: shown on when the load is powered.
- "Pulse a KMtronic relay" scene action: a relay on for 1 to 3600 seconds,
  then off again; a pulse still running when the integration stops is ended.
- The DS18B20 probes of a KMtronic LAN temperature monitor, in °C.
- "KMtronic relays" dashboard widget: relays, temperatures, and a button to
  switch or pulse a relay.
- Scene triggers when a board stops answering and answers again.
- Texts and documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-kmtronic/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-kmtronic/releases/tag/v1.0.0

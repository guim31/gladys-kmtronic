// -----------------------------------------------------------------------------
// Every text the code shows to the user, in the four languages of the Gladys
// interface (en, fr, de, es). German says "du", Spanish says "usted".
// test/i18n.test.js checks that each one exists in all four, is not empty
// and fits where it is shown, and that no other source file writes a text.
//
// Vocabulary taken from the Gladys interface (front/src/config/i18n). Brand
// names are not translated.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

/** The text of one language, English when it is missing. */
export function pick(text, language) {
  return text?.[language] ?? text?.en ?? '';
}

/** A multi-language object built by one function per language. */
export function localize(build) {
  return Object.fromEntries(LANGUAGES.map((language) => [language, build(language)]));
}

/** Decimal number in the conventions of a language, without thousands separator. */
export function formatNumber(value, digits, language) {
  const text = Number(value).toFixed(digits);
  return language === 'en' ? text : text.replace('.', ',');
}

// --- Device and feature names (frozen by Gladys when the device is created) ---

export const DEVICE_NAMES = {
  /** A relay of a board ("KMtronic", "KMtronic 2"...). */
  relay: (board, id) => ({
    en: `${board} relay ${id}`,
    fr: `${board} relais ${id}`,
    de: `${board} Relais ${id}`,
    es: `${board} relé ${id}`,
  }),
  /** A temperature probe without a name in the board. */
  sensor: (board, id) => ({
    en: `${board} probe ${id}`,
    fr: `${board} sonde ${id}`,
    de: `${board} Fühler ${id}`,
    es: `${board} sonda ${id}`,
  }),
};

export const FEATURE_NAMES = {
  state: { en: 'Relay', fr: 'Relais', de: 'Relais', es: 'Relé' },
  temperature: { en: 'Temperature', fr: 'Température', de: 'Temperatur', es: 'Temperatura' },
};

// --- Relay states and commands (widget, 24 characters at most) ---

export const STATE_TEXT = {
  on: { en: 'On', fr: 'Allumé', de: 'Ein', es: 'Encendido' },
  off: { en: 'Off', fr: 'Éteint', de: 'Aus', es: 'Apagado' },
};

export const COMMAND_TEXT = {
  on: { en: 'Switch on', fr: 'Allumer', de: 'Einschalten', es: 'Encender' },
  off: { en: 'Switch off', fr: 'Éteindre', de: 'Ausschalten', es: 'Apagar' },
  pulse: { en: 'Pulse', fr: 'Impulsion', de: 'Impuls', es: 'Impulso' },
};

// --- Widget ---

export const WIDGET_TEXT = {
  control: {
    en: 'Control a relay',
    fr: 'Piloter un relais',
    de: 'Relais steuern',
    es: 'Controlar un relé',
  },
  relay: { en: 'Relay', fr: 'Relais', de: 'Relais', es: 'Relé' },
  command: { en: 'Command', fr: 'Commande', de: 'Befehl', es: 'Orden' },
  duration: {
    en: 'Pulse length (s)',
    fr: "Durée d'impulsion (s)",
    de: 'Impulsdauer (s)',
    es: 'Duración (s)',
  },
  unreachable: {
    en: 'Not answering',
    fr: 'Ne répond pas',
    de: 'Antwortet nicht',
    es: 'No responde',
  },
};

export const WIDGET_MESSAGES = {
  notConfigured: {
    en: 'Enter the address of your KMtronic board in the configuration of the integration.',
    fr: "Saisissez l'adresse de votre carte KMtronic dans la configuration de l'intégration.",
    de: 'Gib die Adresse deiner KMtronic-Karte in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección de su placa KMtronic en la configuración de la integración.',
  },
  noData: {
    en: 'No reading from the KMtronic board yet.',
    fr: 'Pas encore de lecture de la carte KMtronic.',
    de: 'Noch keine Werte von der KMtronic-Karte.',
    es: 'Todavía no hay lecturas de la placa KMtronic.',
  },
};

// --- Errors of a board (connection status, test, actions) ---

export const ERROR_TEXT = {
  unreachable: {
    en: 'does not answer: check its address and that it is powered',
    fr: "ne répond pas : vérifiez son adresse et qu'elle est alimentée",
    de: 'antwortet nicht: Prüfe die Adresse und die Stromversorgung',
    es: 'no responde: compruebe su dirección y que esté alimentada',
  },
  auth: {
    en: 'wrong user name or password (admin / admin by default)',
    fr: "nom d'utilisateur ou mot de passe incorrect (admin / admin par défaut)",
    de: 'falscher Benutzername oder falsches Passwort (Standard: admin / admin)',
    es: 'usuario o contraseña incorrectos (admin / admin por defecto)',
  },
  not_kmtronic: {
    en: 'no KMtronic status page (status.xml) at this address',
    fr: "pas de page d'état KMtronic (status.xml) à cette adresse",
    de: 'keine KMtronic-Statusseite (status.xml) unter dieser Adresse',
    es: 'no hay página de estado KMtronic (status.xml) en esta dirección',
  },
  http: {
    en: 'unexpected answer of the board',
    fr: 'réponse inattendue de la carte',
    de: 'unerwartete Antwort der Karte',
    es: 'respuesta inesperada de la placa',
  },
};

/** "<name>: <text>", with the colon of the language (a space before it in French). */
export const labelled = (name, text, language) =>
  `${name}${language === 'fr' ? ' : ' : ': '}${text}`;

/** A multi-language "<name>: <error>". */
export const errorOf = (name, kind) =>
  localize((language) =>
    labelled(name, pick(ERROR_TEXT[kind] ?? ERROR_TEXT.http, language), language),
  );

// --- Connection status, test and action messages ---

export const MESSAGES = {
  notConfigured: {
    en: 'Enter the address of your KMtronic board in the configuration.',
    fr: "Saisissez l'adresse de votre carte KMtronic dans la configuration.",
    de: 'Gib die Adresse deiner KMtronic-Karte in der Konfiguration ein.',
    es: 'Introduzca la dirección de su placa KMtronic en la configuración.',
  },
  invalidHost: {
    en: 'A board address is not valid: type its IP address, e.g. 192.168.1.199.',
    fr: "Une adresse de carte n'est pas valide : saisissez son adresse IP, par ex. 192.168.1.199.",
    de: 'Eine Kartenadresse ist ungültig: Gib die IP-Adresse ein, z. B. 192.168.1.199.',
    es: 'Una dirección de placa no es válida: introduzca su dirección IP, p. ej. 192.168.1.199.',
  },
  invalidInverted: {
    en: 'A list of relays wired on NC is not valid: type relay numbers such as 2, 5, or "all". That board is ignored until then.',
    fr: "Une liste de relais câblés sur NC n'est pas valide : saisissez des numéros de relais comme 2, 5, ou « all ». Cette carte est ignorée d'ici là.",
    de: 'Eine Liste der an NC angeschlossenen Relais ist ungültig: Gib Relaisnummern wie 2, 5 oder „all“ ein. Diese Karte wird bis dahin ignoriert.',
    es: 'Una lista de relés cableados en NC no es válida: introduzca números de relé como 2, 5, o «all». Esa placa se ignora hasta entonces.',
  },
  /** "Test the connection": one line per board. */
  found: ({ name, relays, sensors }) =>
    localize((language) =>
      labelled(
        name,
        {
          en: `OK, ${relays} relay(s)${sensors ? `, ${sensors} temperature probe(s)` : ''}`,
          fr: `OK, ${relays} relais${sensors ? `, ${sensors} sonde(s) de température` : ''}`,
          de: `OK, ${relays} Relais${sensors ? `, ${sensors} Temperaturfühler` : ''}`,
          es: `OK, ${relays} relé(s)${sensors ? `, ${sensors} sonda(s) de temperatura` : ''}`,
        }[language],
        language,
      ),
    ),
  unknownRelay: {
    en: 'Choose a relay of a KMtronic board (not a temperature probe).',
    fr: "Choisissez un relais d'une carte KMtronic (pas une sonde de température).",
    de: 'Wähle ein Relais einer KMtronic-Karte (keinen Temperaturfühler).',
    es: 'Elija un relé de una placa KMtronic (no una sonda de temperatura).',
  },
  unknownCommand: {
    en: 'Unknown command: choose switch on, switch off or pulse.',
    fr: 'Commande inconnue : choisissez allumer, éteindre ou impulsion.',
    de: 'Unbekannter Befehl: Wähle Einschalten, Ausschalten oder Impuls.',
    es: 'Orden desconocida: elija encender, apagar o impulso.',
  },
  invalidDuration: {
    en: 'The pulse length must be a whole number of seconds, from 1 to 3600.',
    fr: "La durée d'impulsion doit être un nombre entier de secondes, de 1 à 3600.",
    de: 'Die Impulsdauer muss eine ganze Zahl von Sekunden sein, von 1 bis 3600.',
    es: 'La duración del impulso debe ser un número entero de segundos, de 1 a 3600.',
  },
  commandFailed: (name, error) =>
    localize((language) =>
      labelled(
        name,
        {
          en: 'command not applied, ',
          fr: 'commande non appliquée, ',
          de: 'Befehl nicht ausgeführt, ',
          es: 'orden no aplicada, ',
        }[language] + pick(ERROR_TEXT[error] ?? ERROR_TEXT.http, language),
        language,
      ),
    ),
  stopping: {
    en: 'The integration is stopping: try again in a moment.',
    fr: "L'intégration s'arrête : réessayez dans un instant.",
    de: 'Die Integration wird beendet: Versuche es gleich noch einmal.',
    es: 'La integración se está deteniendo: inténtelo de nuevo en un momento.',
  },
  notConfirmed: (name) => ({
    en: `${name}: the board did not confirm the new state.`,
    fr: `${name} : la carte n'a pas confirmé le nouvel état.`,
    de: `${name}: Die Karte hat den neuen Zustand nicht bestätigt.`,
    es: `${name}: la placa no confirmó el nuevo estado.`,
  }),
  done: (name, command, seconds) =>
    ({
      on: {
        en: `${name} switched on.`,
        fr: `${name} allumé.`,
        de: `${name} eingeschaltet.`,
        es: `${name} encendido.`,
      },
      off: {
        en: `${name} switched off.`,
        fr: `${name} éteint.`,
        de: `${name} ausgeschaltet.`,
        es: `${name} apagado.`,
      },
      pulse: {
        en: `${name} on for ${seconds} s.`,
        fr: `${name} allumé pendant ${seconds} s.`,
        de: `${name} für ${seconds} s eingeschaltet.`,
        es: `${name} encendido durante ${seconds} s.`,
      },
    })[command],
};

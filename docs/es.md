# KMtronic

Controle los relés de sus placas KMtronic LAN (LAN Ethernet IP de 1, 2, 4 u 8 relés, relés WEB como
el W2CR) y lea las sondas DS18B20 de un monitor de temperatura KMtronic LAN desde Gladys, en su red
local, mediante la interfaz HTTP integrada en las placas.

> Desarrollada sin el hardware, a partir de la documentación de KMtronic y de la integración de Home
> Assistant: sus comentarios son bienvenidos. Si algo no funciona como se describe, dígalo en el
> foro de Gladys.

## Presentación

- Un dispositivo de Gladys por relé, con su interruptor. Tras cada orden, la integración vuelve a
  leer la placa: el estado mostrado en Gladys es el del relé.
- Un relé cableado en su contacto NC puede invertirse, para que «encendido» en Gladys signifique
  siempre «la carga está alimentada».
- Una acción de escena **impulso**: encender un relé unos segundos y apagarlo después (portón,
  cerradero, timbre, contacto de caldera).
- Un dispositivo por sonda DS18B20 de un monitor de temperatura LAN, con su temperatura.
- Un widget de panel con los relés y las temperaturas de una placa, y un botón para conmutar un relé
  o enviarle un impulso.
- Disparadores de escena cuando una placa deja de responder y cuando responde de nuevo.

Todo se queda en su red local: sin cuenta en la nube, sin acceso a internet.

## Requisitos

- Gladys Assistant 5.2 o posterior.
- Una placa KMtronic LAN que responda a `http://<dirección>/status.xml` (todas las placas de relés
  LAN de KMtronic y el monitor de temperatura LAN DS18B20 lo hacen).
- La placa y Gladys en la misma red, la placa con una dirección IP fija (dirección de fábrica:
  `192.168.1.199`).

## Configuración

1. Abra una vez la página web de la placa en un navegador para comprobar su dirección y su cuenta
   (cuenta de fábrica: `admin` / `admin`; se cambia en **Authorization Configuration**).
2. En Gladys, abra **Integraciones → KMtronic → Configuración**. Para cada placa (hasta tres),
   introduzca:
   - su **dirección**: la dirección IP (`192.168.1.199`), con un puerto si lo ha cambiado
     (`192.168.1.199:8080`);
   - el **usuario** y la **contraseña** de su interfaz web;
   - los **relés cableados en NC**, si los hay (ver más abajo).
3. Elija el **intervalo de actualización** (10 segundos por defecto) y el **idioma** de los nombres
   y mensajes.
4. Guarde y pulse **Probar la conexión**: una línea por placa, con sus relés y sondas.
5. Abra la pestaña **Descubrir** y añada los dispositivos que desee.

Mantenga cada placa en su posición (placa 1, 2 o 3): las placas no dan número de serie, así que la
posición identifica sus relés en Gladys. Mover una placa crea dispositivos nuevos.

## Dispositivos

| Dispositivo | Función     | Unidad | Notas                                          |
| ----------- | ----------- | ------ | ---------------------------------------------- |
| Relé        | Relé        |        | un interruptor, controlable, leído en la placa |
| Sonda       | Temperatura | °C     | DS18B20 de un monitor de temperatura LAN       |

Un relé se llama `KMtronic relé 3` (`KMtronic 2 relé 3` en la segunda placa), una sonda toma el
nombre dado en el monitor de temperatura. Cámbieles el nombre en Gladys como desee.

Un relé conmutado desde otro lugar (la página web de la placa, otro programa) aparece en Gladys en
el intervalo de actualización. Las temperaturas se envían a Gladys como máximo una vez por minuto.
Una sonda sin lectura (desconectada, o 85 °C, el valor de una sonda que nunca ha medido) no envía
nada.

## Relés cableados en NC

Cada relé tiene tres contactos: COM, NO (cerrado cuando el relé está activado) y NC (cerrado cuando
está en reposo). Si su carga está en NC, introduzca el número de ese relé en **relés cableados en
NC** (`2, 5`, o `all` para todos los relés de la placa): Gladys lo muestra entonces **encendido**
cuando la carga está alimentada, y el interruptor envía la orden contraria a la placa. Es la opción
«reverse» de Home Assistant, relé por relé.

Una lista ilegible (`2,x`) deja de lado toda la placa, con un mensaje, en lugar de controlar un relé
con la lógica equivocada.

## Impulsos

La acción de escena **Impulso en un relé KMtronic** enciende un relé y lo apaga tras el número de
segundos elegido (de 1 a 3600). El botón del widget ofrece lo mismo. Conviene saber:

- la escena continúa de inmediato, sin esperar el final del impulso;
- otra orden sobre el mismo relé (el interruptor, otro impulso) sustituye el final previsto;
- si la placa no responde al final del impulso, la integración lo reintenta 5 segundos
  después, y luego cada vez menos a menudo (como máximo una vez por minuto), hasta lograrlo o hasta
  que otra orden sobre el relé lo sustituya;
- si la integración se detiene durante un impulso (actualización, reinicio de Gladys), el relé se
  apaga en el acto.

Las placas de relés no tienen impulso propio: el final del impulso lo envía la integración.

## Widget

Añada el widget **Relés KMtronic** a un panel. Sus ajustes:

- **Placa**: cualquier dispositivo de la placa que se mostrará (la primera placa si está vacío);
- **Mostrar las temperaturas**: las sondas de la placa, cuatro como máximo;
- **Mostrar el botón de control**: un botón que abre un formulario para elegir un relé, una orden
  (encender, apagar, impulso) y la duración del impulso.

La lista muestra diez relés como máximo (los diez primeros de una placa más grande).

El widget muestra los nombres que dio a los dispositivos en Gladys. Nunca consulta la placa: muestra
la última lectura.

## Escenas

Disparadores:

- **Placa KMtronic dejó de responder**: una placa que respondía deja de responder (corte de luz, red
  caída, desenchufada). Variable: el nombre de la placa (`KMtronic`, `KMtronic 2`…). No se dispara
  nada para una placa que ya estaba muda al arrancar la integración.
- **Placa KMtronic responde de nuevo**: la misma placa responde de nuevo, por ejemplo tras un corte
  de luz. Sus relés pueden estar entonces en su estado de arranque: una escena puede restablecerlos.

Acción **Impulso en un relé KMtronic**: ver más arriba.

El interruptor de cada relé y la temperatura de cada sonda también se pueden usar en las condiciones
y acciones de las escenas, como cualquier dispositivo de Gladys.

## Seguridad

Un relé puede controlar cualquier cosa: un portón, un calefactor, una bomba. Cualquier interruptor
de Gladys puede accionarse desde el panel, las escenas y los asistentes de voz (incluido un «apagar
todo»). Para un portón o un cerradero, prefiera la acción de impulso en una escena al interruptor
del panel, y no exponga el relé a un asistente de voz.

## Solución de problemas

- **«no responde»**: compruebe la dirección y el puerto, que la placa esté alimentada (12 V) y que
  esté en la misma red.
- **«usuario o contraseña incorrectos»**: la cuenta de la página web de la placa (`admin` / `admin`
  por defecto).
- **«no hay página de estado KMtronic»**: otro aparato responde en esa dirección, o la placa no es
  una placa KMtronic LAN.
- **«la placa no confirmó el nuevo estado»**: la placa aceptó la orden pero su página de estado
  muestra el estado anterior. Compruebe la alimentación de 12 V de los relés.
- Ponga `LOG_LEVEL=debug` en el contenedor para una línea por lectura.

## Límites

- Desarrollada sin el hardware, a partir de la documentación de KMtronic: sus comentarios son
  bienvenidos.
- Hasta tres placas; las placas de relés KMtronic USB, RS485 y Modbus no son compatibles (solo LAN).
- Las entradas digitales de algunas placas no se leen: su página de estado no las documenta.
- HTTP, con la cuenta de la página web: las placas no cifran (se acepta una dirección escrita con
  `https://`, sin comprobar su certificado).

## Datos y red

- La integración solo habla con las direcciones de placas que usted introdujo, por HTTP en su red
  local.
- El usuario y la contraseña se quedan en la configuración de Gladys; nunca se escriben en los
  registros. No se guarda nada en disco.
- Sin nube, sin cuenta, ningún dato sale de su red.

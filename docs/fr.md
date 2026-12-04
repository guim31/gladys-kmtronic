# KMtronic

Pilotez les relais de vos cartes KMtronic LAN (LAN Ethernet IP 1, 2, 4 ou 8 relais, relais WEB
comme le W2CR) et lisez les sondes DS18B20 d'un moniteur de température KMtronic LAN depuis Gladys,
sur votre réseau local, par l'interface HTTP intégrée aux cartes.

> Développée sans le matériel, d'après la documentation de KMtronic et l'intégration Home
> Assistant : vos retours sont les bienvenus. Si quelque chose ne se passe pas comme décrit,
> dites-le sur le forum Gladys.

## Présentation

- Un appareil Gladys par relais, avec son interrupteur. Après chaque commande, l'intégration relit
  la carte : l'état affiché dans Gladys est celui du relais.
- Un relais câblé sur son contact NC peut être inversé, pour qu'« allumé » dans Gladys signifie
  toujours « la charge est alimentée ».
- Une action de scène **impulsion** : allumer un relais quelques secondes puis l'éteindre (portail,
  gâche, sonnette, contact de chaudière).
- Un appareil par sonde DS18B20 d'un moniteur de température LAN, avec sa température.
- Un widget de tableau de bord avec les relais et les températures d'une carte, et un bouton pour
  commuter un relais ou lui envoyer une impulsion.
- Des déclencheurs de scène quand une carte ne répond plus et quand elle répond de nouveau.

Tout reste sur votre réseau local : ni compte cloud, ni accès à internet.

## Prérequis

- Gladys Assistant 5.2 ou plus récent.
- Une carte KMtronic LAN qui répond à `http://<adresse>/status.xml` (toutes les cartes relais LAN
  KMtronic et le moniteur de température LAN DS18B20).
- La carte et Gladys sur le même réseau, la carte à une adresse IP fixe (adresse d'usine :
  `192.168.1.199`).

## Configuration

1. Ouvrez une fois la page web de la carte dans un navigateur pour vérifier son adresse et son
   compte (compte d'usine : `admin` / `admin` ; modifiable dans **Authorization Configuration**).
2. Dans Gladys, ouvrez **Intégrations → KMtronic → Configuration**. Pour chaque carte (jusqu'à
   trois), saisissez :
   - son **adresse** : l'adresse IP (`192.168.1.199`), avec un port si vous l'avez changé
     (`192.168.1.199:8080`) ;
   - le **nom d'utilisateur** et le **mot de passe** de son interface web ;
   - les **relais câblés sur NC**, s'il y en a (voir plus bas).
3. Choisissez l'**intervalle de rafraîchissement** (10 secondes par défaut) et la **langue** des
   noms et des messages.
4. Enregistrez, puis cliquez sur **Tester la connexion** : une ligne par carte, avec ses relais et
   ses sondes.
5. Ouvrez l'onglet **Découverte** et ajoutez les appareils voulus.

Gardez chaque carte à sa place (carte 1, 2 ou 3) : les cartes ne donnent pas de numéro de série,
c'est donc la place qui nomme leurs relais dans Gladys. Déplacer une carte crée de nouveaux
appareils.

## Appareils

| Appareil | Fonctionnalité | Unité | Remarques                                     |
| -------- | -------------- | ----- | --------------------------------------------- |
| Relais   | Relais         |       | un interrupteur, pilotable, relu sur la carte |
| Sonde    | Température    | °C    | DS18B20 d'un moniteur de température LAN      |

Un relais s'appelle `KMtronic relais 3` (`KMtronic 2 relais 3` sur la deuxième carte), une sonde
prend le nom donné dans le moniteur de température. Renommez-les dans Gladys comme vous voulez.

Un relais commuté ailleurs (la page web de la carte, un autre programme) apparaît dans Gladys dans
l'intervalle de rafraîchissement. Les températures partent vers Gladys une fois par minute au plus.
Une sonde sans mesure (débranchée, ou 85 °C, la valeur d'une sonde qui n'a jamais mesuré) n'envoie
rien.

## Relais câblés sur NC

Chaque relais a trois contacts : COM, NO (fermé quand le relais est actif) et NC (fermé quand il est
au repos). Si votre charge est sur NC, saisissez le numéro de ce relais dans **relais câblés sur
NC** (`2, 5`, ou `all` pour tous les relais de la carte) : Gladys le montre alors **allumé** quand
la charge est alimentée, et l'interrupteur envoie la commande inverse à la carte. C'est l'option
« reverse » de Home Assistant, relais par relais.

Une liste illisible (`2,x`) met toute la carte de côté, avec un message, plutôt que de piloter un
relais à l'envers.

## Impulsions

L'action de scène **Impulsion sur un relais KMtronic** allume un relais puis l'éteint après le
nombre de secondes choisi (de 1 à 3600). Le bouton du widget propose la même chose. Bon à savoir :

- la scène continue tout de suite, sans attendre la fin de l'impulsion ;
- une autre commande sur le même relais (l'interrupteur, une autre impulsion) remplace la fin
  prévue ;
- si la carte ne répond pas à la fin de l'impulsion, l'intégration réessaie 5 secondes
  plus tard, puis de moins en moins souvent (une fois par minute au plus), jusqu'à réussir ou
  jusqu'à ce qu'une autre commande sur le relais la remplace ;
- si l'intégration s'arrête pendant une impulsion (mise à jour, redémarrage de Gladys), le relais
  est éteint aussitôt.

Les cartes relais n'ont pas d'impulsion à elles : la fin de l'impulsion est envoyée par
l'intégration.

## Widget

Ajoutez le widget **Relais KMtronic** à un tableau de bord. Ses réglages :

- **Carte** : un appareil quelconque de la carte à afficher (la première carte si vide) ;
- **Afficher les températures** : les sondes de la carte, quatre au plus ;
- **Afficher le bouton de pilotage** : un bouton qui ouvre un formulaire pour choisir un relais,
  une commande (allumer, éteindre, impulsion) et la durée de l'impulsion.

La liste montre dix relais au plus (les dix premiers d'une carte plus grande).

Le widget affiche les noms donnés aux appareils dans Gladys. Il n'interroge jamais la carte : il
montre la dernière lecture.

## Scènes

Déclencheurs :

- **Carte KMtronic injoignable** : une carte qui répondait ne répond plus (coupure de courant,
  réseau en panne, débranchée). Variable : le nom de la carte (`KMtronic`, `KMtronic 2`…). Rien ne
  se déclenche pour une carte déjà muette au démarrage de l'intégration.
- **Carte KMtronic de nouveau joignable** : la même carte répond de nouveau, par exemple après une
  coupure de courant. Ses relais peuvent alors être dans leur état de démarrage : une scène peut
  les remettre en place.

Action **Impulsion sur un relais KMtronic** : voir plus haut.

L'interrupteur de chaque relais et la température de chaque sonde s'utilisent aussi dans les
conditions et les actions des scènes, comme tout appareil de Gladys.

## Sécurité

Un relais peut piloter n'importe quoi : un portail, un radiateur, une pompe. Tout interrupteur de
Gladys peut être actionné par le tableau de bord, les scènes et les assistants vocaux (un « tout
éteindre » compris). Pour un portail ou une gâche, préférez l'action d'impulsion dans une scène à
l'interrupteur du tableau de bord, et n'exposez pas le relais à un assistant vocal.

## Dépannage

- **« ne répond pas »** : vérifiez l'adresse et le port, que la carte est alimentée (12 V) et
  qu'elle est sur le même réseau.
- **« nom d'utilisateur ou mot de passe incorrect »** : le compte de la page web de la carte
  (`admin` / `admin` par défaut).
- **« pas de page d'état KMtronic »** : un autre appareil répond à cette adresse, ou la carte n'est
  pas une carte KMtronic LAN.
- **« la carte n'a pas confirmé le nouvel état »** : la carte a accepté la commande mais sa page
  d'état montre l'ancien état. Vérifiez l'alimentation 12 V des relais.
- Mettez `LOG_LEVEL=debug` sur le conteneur pour une ligne par lecture.

## Limites

- Développée sans le matériel, d'après la documentation de KMtronic : vos retours sont les
  bienvenus.
- Jusqu'à trois cartes ; les cartes relais KMtronic USB, RS485 et Modbus ne sont pas prises en
  charge (LAN seulement).
- Les entrées numériques de certaines cartes ne sont pas lues : leur page d'état ne les documente
  pas.
- HTTP, avec le compte de la page web : les cartes ne chiffrent pas (une adresse saisie avec
  `https://` est acceptée, son certificat n'est pas vérifié).

## Données et réseau

- L'intégration ne parle qu'aux adresses de cartes que vous avez saisies, en HTTP sur votre réseau
  local.
- Le nom d'utilisateur et le mot de passe restent dans la configuration de Gladys ; ils ne sont
  jamais écrits dans les journaux. Rien n'est stocké sur disque.
- Pas de cloud, pas de compte, aucune donnée ne quitte votre réseau.

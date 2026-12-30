// Constantes del juego. Unidades: metros, segundos.

export const PITCH = {
  // Medidas reales de un campo reglamentario.
  length: 105,
  width: 68,
  goalWidth: 7.32,
  goalHeight: 2.44,
  goalDepth: 2,
  boxDepth: 16.5,
  boxWidth: 40.32,
  smallBoxDepth: 5.5,
  smallBoxWidth: 18.32,
  penaltySpot: 11,
  centerRadius: 9.15,
};

// Campo de entrenamiento: más pequeño, centrado dentro del estadio (sus líneas se pintan en amarillo
// encima del campo grande, que no se mueve). Medidas de fútbol 7.
export const TRAINING_PITCH = {
  length: 50,
  width: 32,
  goalWidth: 6,
  goalHeight: 2,
  goalDepth: 1.5,
  boxDepth: 12,
  boxWidth: 26,
  smallBoxDepth: 5,
  smallBoxWidth: 12,
  penaltySpot: 9,
  centerRadius: 6,
};

// Campo en juego: dónde están las líneas y las porterías del partido actual, en las coordenadas del
// estadio (PITCH). Con el campo grande coincide con PITCH; con el de entrenamiento es un rectángulo
// centrado. x0/x1: líneas de fondo (porterías); y0/y1: bandas. El centro es siempre el mismo.
export const FIELD = {};
export function setField(small = false) {
  const s = small ? TRAINING_PITCH : PITCH;
  Object.assign(FIELD, s, {
    small,
    x0: (PITCH.length - s.length) / 2, x1: (PITCH.length + s.length) / 2,
    y0: (PITCH.width - s.width) / 2, y1: (PITCH.width + s.width) / 2,
  });
}
setField(false);
// Las distancias de tiro se acortan en el campo pequeño (en el grande, 1; en el de entreno, ≈ 0,67).
export const shotScale = () => Math.min(1, FIELD.length / 75);

// Alcance de las manos del portero (dentro de su área) según su postura: [distancia, altura] en m.
// Tumbado tras una estirada solo llega a balones bajos: lo que le pasa por encima, pasa.
export const KEEPER = {
  standing: [1.1, 2.5],     // de pie (si salta, la altura sube con el salto)
  diving: [1.8, 1.7],       // en el aire, durante la primera parte de la estirada
  divingHigh: [1.8, 2.6],   // estirada alta (a la escuadra): por debajo de highMin le pasa el balón
  highMin: 0.7,
  lying: [1.2, 0.5],        // ya en el suelo, al final de la estirada
  diveAir: 0.35,            // segundos de estirada en el aire (luego, tumbado)
  diveTime: 0.6,
  smother: 8,               // uno contra uno en su área: probabilidad por segundo de quitarle el balón al rival
  priority: 1.5,            // en su área, gana el balón suelto aunque un rival esté hasta esto más cerca (m)
  slowShot: 11,             // un tiro más lento que esto (m/s) es «flojo»…
  slowMiss: 0.24,           // …y se le escapa esta parte de las veces
  pointBlank: 0.3,          // un tiro a bocajarro (le llega antes de estos segundos) que no va al cuerpo casi no lo ve
  stretchMiss: 1.9,         // cuánto le cuesta un tiro fuerte que le pasa lejos del cuerpo
  sideStep: 0.5,            // de lado, ante un tiro, se mueve a esta parte de su velocidad
  diveMiss: 0.75,           // y cada metro de más que ha tenido que estirarse
  sideStepHuman: 0.3,       // tu portero, si no tocas la dirección: el resto lo pones tú
  humanDive: 0.45,          // y si te tiras a tiempo, llega mejor: lo que cuesta estirarse se multiplica por esto
  react: 0.18,              // segundos que tarda en leer un tiro
  standSave: 0.95,          // un tiro a menos de esto de él (m) lo para de pie, sin tirarse
  diveLead: 0.4,            // se tira cuando faltan estos segundos para que le llegue el balón, no antes
  diveSpeed: 6.5,             // velocidad máxima de la estirada (m/s)
  alertDist: 45,            // balón a menos de esto de su portería: alerta
  tenseDist: 24,            // rival con balón encarando a menos de esto: tenso
  // Fuera de su área juega con los pies, y cuanto más se aleja, peor: habilidad en el borde del área,
  // la que pierde al recorrer el campo entero y la mínima.
  feet: [0.9, 1.1, 0.35],
  feetSteal: 3,             // y más fácil es quitársela
  holdMax: 8,               // tu portero, con el balón en las manos: a los tantos segundos saca solo
  pickDist: 32,             // si lo has cogido con «cambiar», lo llevas mientras el balón esté a menos de esto de tu portería
  diveRival: 4,             // sin tiro, solo te puedes tirar si un rival con balón está a menos de esto
  controlHold: 0.5,         // tras el peligro, sigues con el portero este tiempo antes de volver a un jugador
};

// Alrededor del campo: vallas publicitarias y, detrás, la grada (para el balón fuera de juego).
export const WALLS = {
  far: 4.2,             // metros por detrás de la banda lejana
  near: 5.5,            // por detrás de la banda cercana (la zona de los banquillos)
  end: 4,               // por detrás de las líneas de fondo
  height: 1.0,          // altura de las vallas: por encima, el balón las salta
  stand: 1.6,           // la grada empieza a esta distancia por detrás de la valla
  bounce: 0.35,         // rebote en la valla
};

// Pausas cuando el balón sale: se deja rodar, alguien va a por él y lo lleva al punto del saque.
export const OUT = {
  settleMin: 0.8,       // segundos mínimos de pausa antes de ir a por el balón
  settleMax: 2.2,       // como mucho, aunque aún ruede
  crowdReturn: 1.5,     // lo que tarda el público en devolver un balón que se fue a la grada
  spareBall: 0.8,       // en el campo de entrenamiento, lo que tarda en salir otro balón para sacar
  giveUp: 10,           // si en este tiempo no ha llegado al balón (o al punto), se saca igualmente
  fetchSpeed: 1,        // a qué ritmo va a por el balón (fracción de su velocidad): corriendo
  carrySpeed: 0.95,     // y a qué ritmo vuelve con él en las manos: también corriendo
  throwHeight: 2.2,     // saque de banda: el balón por encima de la cabeza
  carryHeight: 1.0,     // llevándolo en los brazos
  skipAfter: 0.4,       // segundos desde el pitido hasta que un botón salta la pausa (evita saltos sin querer)
  skipFade: 0.2,        // fundido a negro al saltarla (y otro tanto de vuelta)
};

// Distancia reglamentaria en los saques: hasta que quien saca golpea, los rivales no pueden acercarse
// más. Si uno se queda dentro más de encroachTime segundos, el árbitro pita y le saca tarjeta amarilla
// (con la segunda, roja: expulsado). En el campo de entrenamiento, el córner y la falta usan su radio
// del círculo central.
export const RESTART = {
  corner: 9.15,         // córner, falta y saque de puerta (m)
  throw: 2,             // saque de banda (m)
  encroachTime: 2.5,    // segundos dentro antes de la tarjeta
  cardShow: 3,          // segundos que se ve la tarjeta encima del jugador
};

// Faltas: una entrada en plancha que se lleva al rival sin tocar el balón es falta; si toca el balón
// pero entra por la espalda del que lo lleva, casi siempre también. Falta directa donde ha sido (en
// el área, penalti). Probabilidad de tarjeta amarilla según la entrada:
export const FOUL = {
  behindBall: 0.8,      // por detrás, aunque toque el balón: falta este tanto de las veces
  card: 0.08,           // entrada normal
  cardBehind: 0.45,     // por detrás
  cardHard: 0.2,        // y esto más si llega lanzado (más de 6 m/s)
};

// Saque de banda con las manos.
export const THROW = {
  min: 5, max: 16,      // velocidad horizontal (m/s) con fuerza 0 y 1
  vz: 1.5,              // hacia arriba (raso)
  loftVz: 3.5,          // hacia arriba (alto)
};

export const BALL = {
  radius: 0.11,
  maxSpeed: 45,          // ningún golpeo pasa de esto (m/s)
  maxVz: 22,             // ni sube más rápido que esto
  gravity: 9.81,
  groundDecel: 3.2,      // frenado al rodar (m/s²)
  airDrag: 0.12,         // resistencia del aire (proporcional)
  bounce: 0.55,          // rebote vertical contra el suelo
  bounceFriction: 0.82,  // pérdida horizontal en cada bote
  postRadius: 0.06,
  postBounce: 0.7,
};

export const PLAYER = {
  radius: 0.4,
  height: 1.8,
  speed: 6.2,
  sprint: 7.6,           // esprint (doble toque en la misma dirección)
  sprintDoubleTap: 0.3,  // tiempo máximo entre soltar y volver a pulsar para esprintar
  dribbleSpeed: 0.83,    // con el balón se corre algo más despacio (83 %): obliga a ir a toques
  accel: 22,
  brake: 2,              // al soltar la dirección frena esto más fuerte que acelera (no patina)
  turnRate: 12,          // velocidad de giro (rad/s): media vuelta en ~0,26 s
  controlDist: 0.8,      // radio de control: dentro de él, el jugador se hace con el balón y lo atrae al pie
  controlMaxSpeed: 15,   // por encima de esto el balón rebota en vez de controlarse
  kickCooldown: 0.35,
  slideTime: 0.55,
  tackleRange: 3.5,      // solo hay entrada si un rival que disputa el balón está a menos de esto
  burstTime: 0.6,        // acelerón: duración (s)
  burstSpeed: 1.18,      // acelerón: cuánto más rápido
  burstCooldown: 1.2,    // tiempo mínimo entre acelerones
  slideSpeed: 10,
  fallTime: 1.0,
  // Levantarse del suelo (segundos, al azar entre los dos valores): tirarse a por el balón
  // o caer tiene un precio, aunque recuperes la pelota pierdes tiempo.
  getUp: { slide: [0.8, 1.3], fallen: [0.5, 0.9], dive: [0.5, 0.8] },
  jumpSpeed: 4.0,        // velocidad de despegue del salto (≈ 0,8 m de altura)
  // Conducción a toques: el balón nunca va pegado al pie.
  trapTime: 0.25,        // al hacerse con el balón, tiempo que tarda en colocárselo delante
  trapPull: 14,          // fuerza con la que lo atrae (más = más rápido)
  touchReach: 0.6,       // distancia a la que puede tocar el balón al correr
  touchSide: 0.55,       // cuánto puede estar el balón a un lado y aún tocarlo
  touchCooldown: 0.35,   // tiempo mínimo entre toques
  touchPush: 1.30,       // el balón sale a esta proporción de su velocidad (un 30 % más rápido que él)
  humanTouchPush: 1.15,  // el tuyo lo lleva más cerca: el balón sale solo un 15 % más rápido que él
  stopBall: 10,          // al soltar la dirección con el balón, lo pisa: lo frena así de rápido (más = antes)
  loseDist: 2.2,         // si el balón se aleja más que esto, deja de tenerlo
  kickReach: 1.0,        // distancia a la que puede golpear el balón
  headReach: 0.9,        // distancia horizontal a la que llega de cabeza
};

// Cansancio. Cada jugador tiene una energía de 1 (fresco) a 0 (agotado), medida en minutos de
// partido (así cansa igual un partido de 2 minutos por parte que uno de 8).
// 5 niveles: verde, verde-naranja, naranja, naranja-rojo y rojo. Cada uno rinde menos.
export const FATIGUE = {
  levels: [0.8, 0.6, 0.4, 0.2],       // energía mínima de los niveles 0..3 (por debajo de 0.2, nivel 4)
  speed: [1, 0.97, 0.93, 0.85, 0.55], // velocidad máxima en cada nivel (en rojo, apenas corre)
  accel: [1, 0.97, 0.92, 0.82, 0.6],  // y aceleración
  drain: 0.033,                       // gasto por minuto de partido corriendo a tope
  ballDrain: 1.3,                     // conducir el balón cansa algo más
  burstDrain: 3,                      // y el acelerón, mucho más
  sprintDrain: 2,                     // esprintar cansa el doble
  recover: 0.012,                     // recuperación por minuto de partido parado
  walk: 2.2,                          // por debajo de esta velocidad (m/s) ya se recupera algo
  halfTime: 0.4,                      // en el descanso se recuperan 2 niveles (cada nivel es 0,2)…
  secondHalf: 4 / 3,                  // …pero en la segunda parte se gasta energía 1/3 más deprisa
};

// Chut a puerta del jugador que manejas: va hacia donde apunta el CUERPO, con ayuda para que
// entre los tres palos si está bien orientado. Fallos: cuerpo mal orientado, correr deprisa,
// pasarse de fuerza (se va alto) o pulsar otra dirección en el último momento (fuera o alto).
export const SHOT = {
  range: 30,            // a menos de esto de la portería, golpear encarándola es chutar
  minPower: 0.12,       // por debajo de esta fuerza es un toque, no un chut
  // Manteniendo el botón en posición de chut, el medidor se llena mucho más deprisa que en un pase
  // (2 s), y cuanto más cerca de la portería, más: no hay tiempo delante del portero.
  fillFar: 1.0,         // segundos en llenarse a la distancia máxima de chut (range)
  fillNear: 0.5,        // segundos en llenarse a fillNearDist o menos
  fillNearDist: 10,
  reach: 1.6,           // en posición de chut golpea el balón hasta a esta distancia (sin esperar a alcanzarlo)
  queueTime: 1.2,       // si pulsas chut y el balón se te ha separado un poco, el chut espera hasta esto a que lo recuperes
  pendingDist: 4,       // …siempre que el balón no esté a más de esto (y nadie más lo haya tocado)
  facing: 0.6,          // cuánto tiene que mirar el cuerpo a portería (coseno; 1 = de frente)
  assist: 0.65,         // cuánto lleva la ayuda el tiro hacia dentro de los palos (0 a 1)
  inside: 0.5,          // la ayuda apunta a esta distancia por dentro de cada palo (m)
  base: 0.03,           // error de dirección siempre presente (rad)
  offAngle: 0.35,       // error extra por cada radián que el cuerpo no mira a portería
  speed: 0.06,          // error extra corriendo a tope
  distance: 0.004,      // error extra por cada metro de distancia a partir de 12 m
  late: 0.12,           // error extra por radián entre la dirección pulsada al soltar y el cuerpo
  lateLift: 2,          // y lo que eso levanta el balón (m/s hacia arriba por radián, al azar)
  overPower: 0.85,      // por encima de esta fuerza el chut se descontrola…
  overError: 0.25,      // …en dirección…
  overLift: 42,         // …y en altura (m/s hacia arriba por cada unidad de fuerza de más, al azar)
  highHeight: [1.4, 2.2], // chut alto: altura a la que llega a la portería si sale bien (m)
};

export const KICK = {
  // Con fuerza 0 el balón apenas avanza un par de metros (toque); con fuerza 1, un chut.
  // La curva (potencia > 1) da más precisión en los pases flojos.
  groundMin: 3, groundMax: 31,
  loftMin: 5, loftMax: 25,
  loftVzMin: 3, loftVzMax: 11,
  curve: 1.3,
  // Medidor de fuerza (segundos).
  autoUp: 1.0,           // automático: de flojo a fuerte
  autoDown: 0.5,         // automático: de vuelta a flojo
  manualUp: 2.0,         // manteniendo el botón: de flojo a fuerte (y lo mismo de vuelta)
  holdTime: 0.15,        // a partir de aquí la pulsación cuenta como «mantener»
  assistMin: 0.13,       // por debajo de esta fuerza no hay ayuda al pase (es un toque)
  touchPower: 0.02,      // toque cortito si te pasas de fuerza y el medidor vuelve a cero
  queueTime: 0.4,        // si el balón no está al alcance, el golpeo espera hasta esto
  autoRestart: 4,        // si te toca sacar y no golpeas en estos segundos, saca el jugador solo
  trailTime: 0.7,        // la línea de trayectoria se queda esto tras el golpeo, desvaneciéndose
  headerSpeed: 14,
  volleySpeed: 22,
};

export const COLORS = [
  { name: 'Rojo', shirt: '#d63a3a', shorts: '#ffffff' },
  { name: 'Azul', shirt: '#2f6fe0', shorts: '#16285a' },
  { name: 'Verde', shirt: '#1f9d55', shorts: '#ffffff' },
  { name: 'Amarillo', shirt: '#f2c230', shorts: '#1b1b1b' },
  { name: 'Blanco', shirt: '#f4f4f4', shorts: '#1b1b1b' },
  { name: 'Negro', shirt: '#262626', shorts: '#e8e8e8' },
  { name: 'Naranja', shirt: '#f07b22', shorts: '#1b1b1b' },
  { name: 'Morado', shirt: '#7b4bd1', shorts: '#ffffff' },
];

// Ritmo del juego (opción del menú). Solo cambia cómo piensa la IA, no la velocidad de carrera.
//  control: segundos que tarda un jugador de la CPU, tras recibir, en mirar, controlar y jugar
//           (al azar entre los dos valores); con un rival encima (a menos de pressDist m), pressured.
//  cushion: un balón a media altura (por debajo de la cabeza) sin rivales cerca se controla
//           (pecho, muslo) en vez de rematarlo de volea a la primera.
export const PACE = {
  pausado: { control: [0.8, 1.2], pressured: 0.6, pressDist: 1.5, cushion: true },
  rapido: { control: [0.35, 0.8], pressured: 0.35, pressDist: 2.5, cushion: false },
};

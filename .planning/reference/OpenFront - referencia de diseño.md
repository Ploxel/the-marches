# OpenFront — referencia de diseño para The Marches

> Estudiado 2026-11-29 leyendo su código fuente (github.com/openfrontio/OpenFrontIO, commit `3533320`, 28 nov 2026).
> **Licencia: AGPL-3.0** para el código, CC BY-SA 4.0 para `/resources` y "All Rights Reserved" para `/proprietary`. Aquí solo se recogen **técnicas y fórmulas** para reimplementarlas con diseño propio; no se copia código ni assets (copiarlo obligaría a publicar The Marches bajo AGPL).

## Por qué se ve bien (render)
- **Todo el mapa es una textura**: 1 casilla = 1 texel (mapas de ~2000×1700), un único quad en WebGL2 con shaders. No hay un sprite por casilla.
- **Terreno por elevación, sin ruido**: un byte por casilla (tierra/costa/océano + magnitud 0–31) → color en escalones.
  - Llanura `#BEDC8A` (pierde verde con la altura), tierras altas `#DCCB9E` (se aclaran), montaña `#E6E6E6`.
  - Arena de orilla `#CCCB9E`, océano `#4785B5` (más oscuro con la profundidad), agua de costa = 70 % océano + 30 % blanco, fondo/impasable `#3C3C3C`.
- **Territorio translúcido**: color del dueño con alpha ≈0.59 y saturación 0.85 sobre el terreno, que se sigue viendo debajo. Las casillas neutrales no se pintan.
- **Borde de 1 casilla, opaco**: una casilla es borde si algún vecino cardinal tiene otro dueño; color = el del reino oscurecido (~−12 % luminosidad). Es lo que separa reinos sin necesidad de rejilla.
- **Ola de conquista**: las casillas recién conquistadas se reparten en ~9 cubos por hash y se pinta un cubo por fotograma → el frente se ve avanzar en ola, no a saltos.
- **Nombres sobre cada reino**: en el **mayor rectángulo inscrito** del territorio (algoritmo del histograma, recalculado cada ~3 s), tamaño `min(ancho/nº_letras·2, alto/3)`, cifra de tropas debajo a 0.6×, contorno del color del reino, interpolación suave de posición/tamaño, se ocultan si son diminutos.
- **Cámara**: zoom con rueda hacia el cursor, pan arrastrando y con WASD, escala acotada (0.2–20 px/casilla), suavizado exponencial.
- **Vida**: hover que realza el reino señalado (contraste + borde grueso), anillos de ataque animados, pulsos en casillas conquistadas, iconos de estructuras, aura para reinos pequeños, ciclo día/noche (bordes y nombres por encima de la noche).
- **Orden de capas**: terreno → relleno → bordes → estructuras/unidades → efectos → nombres. HUD aparte en DOM.

## Por qué se juega bien (mecánicas)
- **El clic ataca a un dueño, no a una casilla**: envía `tropas × ratio` contra quien posee la casilla (o contra la tierra de nadie) y el frente avanza por **toda la frontera común** durante varios ticks.
- **Ola con prioridad orgánica**: cada tick se conquistan casillas sacadas de un heap; cae antes lo rodeado y lo llano, con un poco de aleatoriedad sembrada → el frente sale como una mancha que crece, no como líneas.
- **El ataque se consume**: cada casilla gasta tropas del ataque; termina cuando quedan < 1. Retirarse devuelve las tropas (−25 % si el objetivo es un jugador). Dos ataques propios al mismo objetivo se fusionan; un contraataque se descuenta del ataque entrante.
- **Coste por terreno**: llano < tierras altas < montaña. Contra tierra libre el coste es fijo; contra un jugador escala con `defensa/ataque` y con la densidad del defensor (tropas/casillas).
- **Ratio de ataque**: por defecto se envía el 20 % de las tropas, ajustable en pasos de 10 % (teclas T/Y).
- **Crecimiento logístico**: `crecimiento ≈ (10 + tropas^0.73/4)·(1 − tropas/máx)` con `máx` creciente con `casillas^0.6`. Muy rápido al principio, se frena cerca del tope.
- **Absorción**: un defensor que queda con muy pocas casillas es absorbido entero → da cierre.
- **Bots en capas**: ahorran hasta un umbral, contraatacan primero al que más les ataca, mantienen una reserva en casa, prefieren tierra libre y si no atacan a un vecino.
- **Ritmo**: 10 ticks/s; victoria al 80 % del mapa (70 % por equipos); fase inicial de spawn en la que cada jugador elige dónde empezar.

## Interfaz en partida
- **Mapa a pantalla completa**; el HUD flota en los bordes, nunca encima del centro.
- **Abajo centro**: barra de control — oro (con "+N" que suben), tropas como barra "actual/máximo" con ritmo de crecimiento, slider del ratio de ataque. Encima, lista de ataques en curso (propios y entrantes).
- **Abajo derecha**: feed de eventos con iconos y sonido ("Conquistaste X", "Y te ataca").
- **Arriba**: leaderboard plegable a la izquierda, tarjeta del reino bajo el cursor en el centro, reloj/pausa a la derecha.
- **Estilo**: paneles navy `#0a1628` al 90 % con `backdrop-filter: blur(8px)`, borde interior blanco al 10 %, números en negrita con `tabular-nums` y sombra para leerse sobre el mapa claro.
- **Controles**: WASD cámara, rueda/QE zoom, C centrar, T/Y ratio, clic derecho = menú radial.

## Qué tomamos para The Marches (diseño propio)
| OpenFront | The Marches |
|---|---|
| Clic = ataque al dueño por todo el frente, en ola | **Toque** = ataque amplio en ola contra el dueño; **arrastre** = misma ola sesgada hacia el punto (dualidad Crownage, D-03) |
| `tile.owner` escrito directamente | La ola **emite fuentes de influencia radio 0**; `territorySystem` sigue siendo el único escritor (GRID-02) |
| Tropas únicas con crecimiento logístico | **Levas** con crecimiento logístico hacia un tope por territorio + **tropas pagadas en oro** fuera del tope (D-06, CK3) |
| Paleta de jugadores LCH | Paleta Okabe-Ito ya decidida, con relleno translúcido y borde oscurecido |
| Mapas de geografía real | Mapa procedural por ruido (agua, costa, llanura, colina, montaña) — D-02 |
| Victoria 80 % | Mantener umbral de dominio de D-09 (ajustable en playtest) |

Fuentes: lectura directa de `src/client/render/gl/*`, `src/client/hud/*`, `src/client/TransformHandler.ts`, `packages/engine/src/execution/AttackExecution.ts`, `packages/engine-lib/src/configuration/Config.ts`, `packages/engine/src/game/NameBoxCalculator.ts`, `map-generator/`. Sin verificar: comportamiento de las "naciones" (`NationAttackBehavior`), detalle de `WinCheckExecution`, duración típica de partida.

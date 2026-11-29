# Fantasy Map Simulator — referencia de diseño para The Marches

> Estudiado 2026-11-29 vía computer-use (app de escritorio, Steam, versión del 18 nov 2026 "mapa basado en píxeles + sistema de comercio"). A diferencia de Crownage, aquí no hay jugador: es una simulación histórica 100% autónoma tipo "hormiguero" — decenas de reinos con cultura/religión/gobierno y miles de personajes nombrados evolucionan solos en tiempo real, con guerras, conquistas, sucesiones y cambios de casa gobernante constantes. No se exploraron a fondo "Generar mapa" (parámetros de generación de mundo) ni el sistema de comercio nuevo (no se encontró pestaña dedicada en el dossier de estado) — quedan como huecos de esta nota.

## Resumen general
Simulador político/histórico en Unity. Reloj con fecha real tipo "d.C." corriendo en tiempo real. Barra inferior: Generar mapa, Apariencia del mapa, Ajustes, Historia, Estadísticas, Editor de mapas, Establecer como fondo de pantalla, Pausar juego, control de velocidad. Click en cualquier reino del mapa abre un dossier con pestañas: Resumen, Territorio, Población, Personas, Cargos, Tipos de unidad, Diplomacia, Crónica.

## Modelado de la IA de los reinos
- **Expansión territorial**: no hay heurística visible en la UI, solo resultados — fronteras cambian por guerras declaradas automáticamente entre vecinos. Se vieron marcadores ✕ de guerra activa apareciendo/desapareciendo en varios frentes en ~20-30s de simulación a 1x.
- **Guerra**: cada guerra tiene objetivo tipado (ej. "Anexión Askal 100%"), bando Atacante/Defensor, **comandante de guerra nombrado** (vinculado a un Personaje, no un stat abstracto), duración, bajas causadas/sufridas por bando. Todo en Diplomacia → Guerras activas.
- **Afinidad (diplomacia/actitud)**: tabla de afinidad **escalar continuo con signo** (ej. -24 a +44, "positivo amistoso, negativo hostil") por cada par de reinos — no 3 categorías discretas. Esto es lo que adoptamos para AI-02 de la Fase 1 de The Marches.
- **Vasallaje/Alianza**: secciones explícitas en Diplomacia, vacías si el reino es independiente — el esquema de datos (señor↔lista de vasallos) existe y se llena solo cuando aplica. Confirma que vasallaje es una relación de datos separable de territorio.
- **Casas nobles**: cada reino tiene ~6 Casas con Influencia (número), Riqueza, Miembros, Provincias controladas, Patriarca y Heredero nombrados, tiempo gobernando. Evento observado: *"La Casa Sambuu jura lealtad a Askal después de perder ante Vortexus. Influencia reducida en 30%"* — perder una guerra puede forzar cambio de vasallaje/lealtad de una casa con penalización cuantificada de Influencia. Algunas casas tienen miembros en dos reinos distintos a la vez (lazos familiares cruzando fronteras políticas).
- **Cargos/consejo**: 4 cargos centrales (Jefe de Estado [hereditario], Jefe de administración, Responsable del tesoro, Comandante del ejército), cada uno con efecto numérico (ej. +1.6% ingresos, +5.5% eficacia de combate), ocupados por Personajes con stats. **Nombramiento automático de IA** activable/desactivable por cargo — la IA llena vacantes y revisa nombramientos no bloqueados periódicamente. Además: 6/6 gobernadores de distrito, 30/30 cargos locales, 1/1 comandante de guerra por conflicto.

## Sucesión/liderazgo y Crónica
- Tabla "Gobernantes anteriores": tipo de sucesión explícito (Hereditaria, Primer gobernante) + causa de fin de mandato explícita (Muerte, o "—" si sigue en el trono) — log histórico tipado, directamente relevante para MORT-01.
- Cada personaje (no solo el gobernante) tiene 4 stats (Carisma/Militar/Diplomacia/Administración) + rasgos de personalidad en texto libre combinable ("Justo, Estratega", "Ambicioso, Cansado de guerra", "Cruel"). 82 personajes listados para un solo reino de 2.3M habitantes.
- **Crónica visual**: gráfico "Fortuna del estado" (territorio en el tiempo) con bandas de color por casa gobernante, "Evolución de las fronteras" (snapshots de mini-mapa político año a año), "Hechos clave" (timeline de eventos clicables que saltan a un snapshot del mapa de ese momento). Referencia visual fuerte para presentar historia dinástica/territorial sin que sea solo texto plano.

## Aplicabilidad directa para The Marches
- **Fase 1 (AI-02, decidido)**: escalar continuo con signo de afinidad hacia el jugador, en vez de 3 categorías — mismo coste de implementación, más expresivo.
- **Fase 1 (AI-01)**: no cambia nuestra heurística codiciosa-pero-cautelosa ya decidida; el juego no expone nada más específico que resultados de guerra.
- **Fase 2 (Vasallaje) — la referencia más madura que hemos mirado**: modelo de Casas (Influencia/Riqueza/Miembros/Patriarca/Heredero), evento "jurar lealtad tras perder guerra + penalización de Influencia", sistema de Cargos/consejo con auto-nombramiento de IA + bloqueo manual. Releer esta nota cuando toque `/gsd-discuss-phase 2`.
- **Fase 3 (Reclutamiento/generales)**: comandante de guerra con nombre propio, vinculado a un Personaje — confirma que el sistema de generales estilo CK3 que planteó el usuario es viable y ya está hecho en un juego real del género.
- **Fase 6 (Mortalidad/sucesión, MORT-01)**: tabla tipada "Gobernantes anteriores" (tipo sucesión + causa de fin) + Crónica visual (fortuna del territorio, fronteras año a año, hechos clave) son un patrón de datos/UI directamente reutilizable.

## Nota técnica: dos builds en la misma carpeta de Steam
El juego ships **dos ejecutables** bajo `...\FantasyMapSimulator\`: la build vieja nativa Unity/IL2CPP en la raíz (`FantasyMapSimulator.exe`, `GameAssembly.dll`, `UnityPlayer.dll`) y una **reescritura en Electron + PixiJS** dentro de `v2\` (`v2\fantasymapsimulator.exe`, `v2\resources\app.asar`) — confirmada por `steamAppId: 3035500` idéntico en ambas y por el changelog ("el mapa pasa a basarse en píxeles", 18 nov 2026). La exploración de UI de más arriba y los hallazgos de código de abajo son sobre la build v2 (Electron+PixiJS), la que está activa ahora mismo.

## Hallazgos de código (análisis estático de `v2\resources\app.asar`, vía sesión lateral con aprobación explícita del usuario)

**Arquitectura confirmada en un juego real shippeado — valida directamente nuestra propia investigación de `research/ARCHITECTURE.md`:**
- La simulación corre en un **Web Worker** separado del render, con un sistema de **Intents** (`INTENT_TYPES`) y estado de ejército explícito (`ARMY_ORDER`/`ARMY_STATE`: idle/moving/engaging/siege/reorganizing/dead) — el mismo patrón Intent→Command→Execution + separación sim/render que recomendamos para SIM-01/SIM-02.
- PRNG con semilla (`alea`) pasado como "stream" nombrado por subsistema (no un RNG global único) + aritmética float32 explícita (`Math.fround`) en todo el scoring de IA — mismo problema de determinismo cross-CPU que tenemos nosotros, resuelto de forma similar a lo que propone nuestra investigación.

**Directamente aplicable a AI-01/AI-02 — con números de referencia concretos:**
- **Afinidad entre naciones como suma de términos nombrados** (no un único score oscuro): `borderPenalty: -25`, `noBorderBonus: +25`, `inWarPenalty: -500`, `allianceBonus: +30`, `truceBonus: +100` (con tope de repetición), `cultureBonus: +15`, `superpowerPenalty: -100`, etc. Patrón legible y depurable — portable tal cual a la estructura de AI-02 (el escalar sigue siendo un único número, pero construido como suma de causas nombradas en vez de un contador opaco).
- **Decisión de declarar guerra**: `evaluateAiWeight(attackerStrength, defenderStrength, affinity, expansionism, isAmbitious)` = ventaja militar + sesgo de hostilidad (afinidad negativa) + sesgo de expansionismo + sesgo de ambición, recortado a [0,1], comparado contra un umbral `declareWeightThreshold: 0.55`. Esto es casi literalmente la heurística "codiciosa pero cautelosa" que ya decidimos para AI-01 — ahora con una forma concreta (suma de sesgos ponderados → recorte [0,1] → umbral) que podemos replicar o adaptar.
- **Reglas de fin de guerra**: `victorScoreThreshold: 50`, `annexDominanceRatio: 3`, `vassalizeAdvantage: 0.65` (con tope de 14 provincias vasallizables).

**Para fases futuras:**
- **Fase 2 (vasallaje)**: vasallaje con `casusBelli: "vassal-revolt"` (los vasallos se pueden rebelar) + comercio especial vasallo-señor — modelo más maduro que el que teníamos previsto.
- **Fase 6 (sucesión/mortalidad)**: sistema de familias con patriarca/heredero/matrimonio `PATRILINEAL`/`MATRILINEAL` + herencia femenina configurable — más rico de lo planeado, mirar en detalle cuando lleguemos a esa fase.
- **Fase 4 (economía/logística)**: comercio **por categorías de bienes** (no un oro único) con rutas de caravana entre naciones y reglas de superávit de exportación — más cercano al modelo Foxhole que al oro único de Crownage. Esto es una señal fuerte para cuando planifiquemos LOGI-01/02: el "sistema de comercio nuevo" del changelog que no pudimos ver por UI resultó ser justo esto.

No se confirmó el coste en oro por tropa/leva en este análisis de código (no apareció en los greps hechos — puede estar en otro módulo del bundle). Todo lo anterior salió de análisis estático (grep) sobre una copia extraída del `app.asar` real en un scratchpad, sin ejecutar ni modificar nada del juego.

## Economía y reclutamiento (2º análisis del worker de simulación, 2026-11-29)
Leído en `sim-worker-*.js` del `app.asar` v2 (código legible, no minificado). Solo ideas y números de referencia; nuestra implementación es propia.
- **Población por provincia** con tope según bioma (cada celda aporta un tope distinto según su tipo), crecimiento multiplicativo lento (×1.002/mes) que en guerra baja (×0.97), suelo mínimo del 30 % del tope, y comida producida/consumida con reservas.
- **Ingreso por provincia** = impuesto por persona (≈0.001/hab) + recursos de la provincia × lo lleno que esté (pob/tope) × multiplicador de densidad (acotado 0.5–2), × (1 − corrupción por baja estabilidad), × eficiencia administrativa (a partir de 10 provincias, penaliza hasta −50 % según la parte del mapa que controlas), × gobernadores/cargos.
- **Anti-acumulación**: si el oro supera ~5 meses de ingresos, los ingresos bajan progresivamente hasta el 10 % y luego el 5 %. La deuda se limita a ~15 meses de ingresos.
- **Mantenimiento de ejércitos** solo cuando atacan o se reorganizan: gratis en territorio propio cerca del centro, crece con la distancia al núcleo y en territorio enemigo se cobra por distancia a la frontera propia más cercana; en el mar es una tarifa fija alta.
- **El oro afecta al combate**: con oro positivo eficacia ×1.1, en deuda ×0.9 (acotado 0.8–1.2).
- **Reclutamiento de la IA**: cada provincia puede mantener un ejército regular (límite ≈ 2/3 del número de provincias), de tamaño proporcional a su población respecto a la mediana del mundo, y descontándolo de esa población. Además hay **movilización de emergencia** (4–7 ejércitos de golpe, con probabilidad y enfriamiento) cuando hay un frente con el enemigo en el núcleo, y se desmovilizan en paz.

**Cómo lo aplicamos en The Marches (fase 1.2, pase de economía):** tope de población por fertilidad del terreno, ingreso = impuesto por población + rendimiento de la tierra escalado por ocupación y eficiencia administrativa, freno a acumular oro, mantenimiento de ejércitos por tamaño y distancia de suministro, deuda que desmoraliza y hace desertar, bonus/malus de combate por oro, crecimiento reducido en guerra, y una IA que recluta por asentamiento y moviliza de emergencia.

## Huecos de esta nota (no explorado)
- Sistema de comercio nuevo (mencionado en el changelog, no se encontró pestaña dedicada en el dossier de estado explorado — puede estar en Territorio o Población).
- Parámetros de "Generar mapa" (generación de mundo): no se llegó a abrir el panel.

Fuente: exploración directa de la app de escritorio vía computer-use (Steam, `FantasyMapSimulator`, build del 18 nov 2026), consultado 2026-11-29.

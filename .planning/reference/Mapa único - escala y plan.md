# Mapa único de The Marches — escala y plan

> 2026-11-29. Mapa de referencia elegido por el usuario: `.planning/reference/ref-map/` (biomas, altura, altura + relieve; capturas de 1919×1079).

## Medidas del mapa de referencia
- **Escala:** la barra de 0–800 km mide 203 px → **≈ 3,94 km por píxel**.
- **Marco del mapa:** ≈ 1900 × 1060 px → **≈ 7.500 × 4.200 km** (≈ 31 M km² entre tierra y mar).
- **Tierra:** ≈ 30 % del marco, unos 600.000 px → **≈ 9,3 M km²**. Es del orden de toda Europa (10 M km²) y unas 2× más ancha.
- **Comparación con lo que tenemos:** el sandbox actual tiene 200 × 130 casillas (13.000 de tierra).
  - Con 1 casilla = 1 px (~4 km): ~2 M casillas, ~600 K de tierra, **×46**.
  - Con 1 casilla = 8 km: ~950 × 530, ~150 K de tierra, ×12.

## Qué implica a esta escala (lo que no escala del sandbox actual)
- **Barridos de todo el mapa:** hoy recorremos el mapa entero muchas veces: frontera compartida, condados, capturas, nombres y el frente de las olas. Con 2 M casillas eso se nota. Hay que indexar por condado y frontera.
- **Pathfinding:** A* casilla a casilla sobre 2 M nodos es caro por cada orden. Los Paradox mueven los ejércitos **de provincia en provincia**. Aquí lo correcto es hacer A* sobre el grafo de condados (unos mil nodos) y dibujar la ruta sobre las casillas.
- **Propiedad del territorio:** hoy cada casilla cambia de dueño una a una (olas, ocupación). A esta escala, y pensando en el multijugador, la unidad de propiedad debe ser el **condado**, como en CK3.
  - La casilla queda solo para el render y el terreno.
  - El estado que se sincroniza en red pasa a ser "dueño por condado + ocupación", unas mil entradas en vez de 2 M.
- **Condados predefinidos en el mapa (estilo Paradox):** en vez de que cada asentamiento cree su condado al vuelo, el mapa trae los condados dibujados de fábrica.
  - Con la densidad de CK3, en 9,3 M km² caben **≈ 1.000–1.200 condados** de ~90 × 90 km (~500 casillas de 4 km cada uno).
  - Agrupados en ducados y reinos de iure.
  - La colonización pasa a ser reclamar condados vacíos, y las olas desaparecen.

## Azgaar: qué sirve (estado a nov. 2026, v1.159)
- **Licencia:** el código es **MIT** y los mapas son tuyos para cualquier uso. A diferencia de Crownage (propietario) y OpenFront (AGPL), aquí **sí podemos reutilizar código** citando la licencia.
- **Datos exportables:** JSON completo y GeoJSON de celdas. Cada celda trae altura, bioma, población, estado, **provincia**, cultura, religión y vecinos. También rutas, ríos, burgos (CSV) y marcadores.
- **Conversor de imagen a altura:** podría tomar la altura de tu mapa y generar encima ríos, biomas, burgos, provincias, rutas, culturas y religiones.
- **Simulaciones nuevas que nos interesan:**
  - 1.157–1.158: economía con precios por oferta y demanda, comercio entre burgos, prosperidad, presupuestos estatales, corrupción y estabilidad, ejército según mantenimiento, aranceles y embargos.
  - 1.159: **simulador de batallas** con batallones, generales, tácticas, obras de campo, asedios, desembarcos, clima y día/noche, más una **Crónica** de guerras, batallas, alianzas y vasallajes.
  - Más: provincias regenerables, rutas y viajes.
  - Es referencia directa para los bloques 2 (batallas CK3) y 3 (diplomacia), y para la economía de comercio de la Fase 4.
- **Encaje con el proyecto:** el plan original (v1.0) ya decía "Azgaar es la única fuente de verdad de la geometría del mundo".

## Tubería propuesta
1. **Origen:** tu mapa.
   - Lo ideal es un export nativo del generador que usaste (heightmap y biomas sin pérdida).
   - Si no, decodificamos las capturas por color: la de altura trae una rampa de color legible y la de biomas, colores por clase.
2. **Azgaar (opcional, recomendado):** importar esa altura y generar ríos, provincias, burgos, rutas, culturas y religiones. Exportar el JSON completo.
3. **Importador de The Marches (una vez, offline):** produce un **asset binario fijo** con:
   - terreno, altura y fertilidad por casilla;
   - el id de condado por casilla;
   - el grafo de condados (vecinos, puertos, rutas);
   - nombres y ducados/reinos de iure.

   Con un hash del asset, todos los clientes del multijugador usan exactamente el mismo mundo.
4. **Juego:** carga el asset. Propiedad, ocupación y ejércitos funcionan por condado; el render va con texturas (terreno a resolución completa, capa política coloreada por condado).

## Decisiones (usuario, 2026-11-29)
- **El mapa sale de Azgaar** y el usuario puede exportarlo. Usamos su export, no las capturas.
- **De Azgaar solo tomamos la geografía física:** altura, biomas, ríos, lagos y costas (quizá rutas).
  - **Culturas y religiones no vienen de Azgaar:** serán dinámicas, simuladas por el juego (en el servidor multijugador y también en un jugador).
  - **Provincias y condados también intentan ser dinámicos:** los genera el juego sobre la geografía y pueden cambiar con la partida. No son fijos de Azgaar.
- **Densidad de condados: ~1.000, como CK3**, desde el primer paso.
- Pendiente de decidir con los datos reales: casilla de 4 km u 8 km.

## Qué exportar desde Azgaar
- En *Tools → Export*: el **JSON completo** ("full"). También el archivo **.map** (copia de seguridad, recarga en Azgaar).
- Dejar ambos en `.planning/reference/ref-map/`.

# FarmaBajío (recetas, replicación y sharding)

Antes de iniciar es necesario tener

- Docker Desktop en ejecución
- mongosh (se puede usar el que viene dentro de los contenedores)
- MongoDB Compass (es opcional, para visualizar los datos)

## Estructura

```
├── scripts/
│   ├── carga_recetas.js        # genera 10,000 recetas de prueba
│   └── carga_ventas.js         # genera 50,000 ventas de prueba
├── replica/
│   └── docker-compose.yml      # replica set de 3 nodos
├── sharding/
│   └── docker-compose.yml      # config server, 2 shards y mongos
└── README.md
```

## 1. Recetas (MongoDB individual)

```bash
docker run -d --name mongo-recetas -p 27017:27017 mongo:7
docker cp scripts/carga_recetas.js mongo-recetas:/tmp/carga_recetas.js
docker exec -it mongo-recetas mongosh --file /tmp/carga_recetas.js
```

La colección `recetas` con validación y el índice se crean desde mongosh
(`docker exec -it mongo-recetas mongosh`). Los comandos están en el
documento de respuestas.

Limpiar: `docker rm -f mongo-recetas`

## 2. Replica set (alta disponibilidad)

Un replica set es un grupo de servidores MongoDB que mantienen los mismos
datos. Si el servidor principal (primario) falla, los demás (secundarios)
eligen a uno nuevo automáticamente, sin perder información.

Este montaje usa 3 contenedores: `mongo1`, `mongo2` y `mongo3`.

### 2.1 Levantar los contenedores

```bash
cd replica
docker compose up -d
```

Crea e inicia los 3 servidores. Todavía no están conectados entre sí.

### 2.2 Iniciar el replica set

```bash
docker exec -it mongo1 mongosh
```

Entra a la consola de MongoDB dentro de `mongo1`. Luego ejecuta:

```javascript
rs.initiate({
  _id: "rs0",
  members: [
    { _id: 0, host: "mongo1:27017" },
    { _id: 1, host: "mongo2:27017" },
    { _id: 2, host: "mongo3:27017" }
  ]
})
```

Define el replica set `rs0` con los 3 nodos. Los nombres de host son los de
los contenedores, que Docker resuelve dentro de su red.

### 2.3 Ver quién es primario y quiénes secundarios

Espera unos 10 segundos y ejecuta:

```javascript
rs.status().members.map(m => ({ nodo: m.name, rol: m.stateStr }))
```

Debe aparecer un `PRIMARY` y dos `SECONDARY`.

### 2.4 Guardar recetas y verificar la replicación

En el nodo que salió como PRIMARY:

```javascript
use farmabajio
db.recetas.insertMany([
  { paciente: "Ana López", medico: "Dr. Ruiz", sucursal: "Aguascalientes",
    fecha: new Date(), medicamentos: [{ nombre: "Paracetamol", dosis: "500 mg" }] },
  { paciente: "Luis Pérez", medico: "Dra. Soto", sucursal: "Zacatecas",
    fecha: new Date(), medicamentos: [{ nombre: "Ibuprofeno", dosis: "400 mg" }] }
])
```

En otra terminal, entra a un secundario (por ejemplo `mongo2`):

```bash
docker exec -it mongo2 mongosh
```

```javascript
db.getMongo().setReadPref("secondary")   // permite leer desde un secundario
use farmabajio
db.recetas.find()                        // las recetas deben aparecer aquí
```

### 2.5 Simular la caída del primario

Suponiendo que el primario es `mongo1`:

```bash
docker kill mongo1
```

Detiene el contenedor de golpe, como una falla real. Desde otro nodo revisa
quién es el nuevo primario y cuándo fue elegido:

```bash
docker exec -it mongo2 mongosh
```

```javascript
rs.status().members.map(m => ({ nodo: m.name, rol: m.stateStr }))
rs.status().members.find(m => m.stateStr === "PRIMARY").electionDate
```

La elección tarda normalmente de 10 a 12 segundos (el tiempo que los nodos
esperan sin señal del primario antes de darlo por caído).

### 2.6 Volver a encender el nodo caído

```bash
docker start mongo1
```

Espera unos segundos y vuelve a ejecutar `rs.status()`. El nodo regresa como
**secundario**, porque ya hay un nuevo primario y todos tienen la misma
prioridad. Se sincroniza con el primario para ponerse al día.

Limpiar: `docker compose down`

## 3. Sharding (distribución de datos)

Sharding reparte los datos de una colección entre varios servidores (shards)
cuando uno solo ya no alcanza. El clúster tiene 4 partes:

| Parte | Contenedor | Función |
|---|---|---|
| Shard 1 y Shard 2 | `shard1`, `shard2` | Guardan cada uno una parte de los datos |
| Config server | `configsvr` | Guarda el "mapa": qué datos viven en qué shard |
| mongos | `mongos` | Puerta de entrada: recibe las consultas y las manda al shard correcto |

### 3.1 Levantar los servidores de datos

```bash
cd sharding
docker compose up -d configsvr shard1 shard2
```

Se levantan primero estos tres porque `mongos` necesita que el config server
ya esté funcionando.

### 3.2 Iniciar el replica set de cada servidor

Cada uno debe iniciarse como un replica set (de un solo nodo). Abre una
consola en cada contenedor y ejecuta su comando:

```bash
docker exec -it configsvr mongosh --port 27019
```
```javascript
rs.initiate({ _id: "cfgrs", configsvr: true, members: [{ _id: 0, host: "configsvr:27019" }] })
```

```bash
docker exec -it shard1 mongosh --port 27018
```
```javascript
rs.initiate({ _id: "shard1rs", members: [{ _id: 0, host: "shard1:27018" }] })
```

```bash
docker exec -it shard2 mongosh --port 27018
```
```javascript
rs.initiate({ _id: "shard2rs", members: [{ _id: 0, host: "shard2:27018" }] })
```

Escribe `exit` para salir de cada consola. Espera unos segundos.

### 3.3 Levantar mongos y registrar los shards

```bash
docker compose up -d mongos
docker exec -it mongos mongosh
```

```javascript
sh.addShard("shard1rs/shard1:27018")   // registra el shard 1
sh.addShard("shard2rs/shard2:27018")   // registra el shard 2
sh.status()                            // muestra que el clúster reconoce los 2 shards
```

### 3.4 Activar sharding con shard key hash

Antes de cargar datos, en la consola de `mongos`:

```javascript
sh.enableSharding("farmabajio")
sh.shardCollection("farmabajio.ventas", { folio: "hashed" })
```

La primera línea habilita sharding en la base de datos. La segunda reparte la
colección `ventas` usando el hash del `folio`, lo que distribuye las ventas de
forma pareja entre los shards.

### 3.5 Cargar 50,000 ventas y ver el reparto

Desde tu terminal normal (no dentro de mongosh):

```bash
docker cp scripts/carga_ventas.js mongos:/tmp/carga_ventas.js
docker exec -it mongos mongosh --file /tmp/carga_ventas.js
```

Luego, en la consola de `mongos`:

```javascript
use farmabajio
db.ventas.getShardDistribution()   // cuántas ventas quedaron en cada shard
```

Deben quedar cerca de 25,000 en cada uno. Si sale desigual, el balanceador
aún está moviendo datos: espera un minuto y repite.

### 3.6 Comparar consultas dirigidas y a todos los shards

```javascript
db.ventas.find({ folio: 25000 }).explain("executionStats")
db.ventas.find({ sucursal: "Jalisco" }).explain("executionStats")
```

Revisa `queryPlanner.winningPlan`:

- Por **folio** (la shard key): `SINGLE_SHARD`, consulta solo 1 shard.
- Por **sucursal**: `SHARD_MERGE`, consulta los 2 shards y junta resultados.

Con el folio, mongos calcula el hash y sabe en qué shard está el dato. Con la
sucursal no puede saberlo y debe preguntar a todos.

Conexión desde Compass: `mongodb://localhost:27017`

Limpiar: `docker compose down`

## Notas

- Los comandos completos de cada sección (validación, índices, shard key, explain) están en el documento de respuestas.

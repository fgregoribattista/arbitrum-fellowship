# 02 - Nitro Chain Monitor

## Descripción
Monitor de métricas en tiempo real para un nodo Arbitrum Nitro local.
Pollea precompiles y RPC cada 3 segundos y muestra los datos en una tabla
de terminal con dump a CSV al finalizar.

## Estructura
- monitor/   — TypeScript + viem, polling loop, display en terminal
- workload/  — Forge script que genera carga de transacciones

## Requisitos
- Nitro testnode corriendo (L1 en :8545, L2 en :8547)
- Node.js 20+
- Foundry (forge, cast)

## Cómo correr

### 1. Monitor
cd monitor
npm install
npm run monitor               # fase idle por defecto
npm run monitor -- --phase=load    # marcar fase de carga en el output

### 2. Workload (en otra terminal)
cd workload
forge install foundry-rs/forge-std --no-commit
PRIVATE_KEY=0xb6b15c8cb491557369f3c7d2c287b053eb229daa9c22138887752191c9520659 \
forge script script/Burst.s.sol --rpc-url arbitrum-local --broadcast

Ctrl+C en el monitor escribe el CSV en monitor/output/metrics-<timestamp>.csv

## Diseño del workload

El script Burst.s.sol despliega un contrato Counter y ejecuta TX_COUNT
llamadas a increment() en broadcast. Se eligió un contrato de una sola
función por tres razones:

1. Gas predecible: ~26,000 gas por tx permite calcular el fill esperado
   antes de correr el script.
2. Sin estado previo: no requiere tokens, liquidez ni inicialización.
   El deploy + loop arranca inmediatamente.
3. Señal limpia: el spike en Fill% y L2 gas price es directamente
   atribuible al volumen de txs, sin variables de confusión.

El objetivo no es testear lógica de negocio sino generar el volumen
necesario para que el monitor pueda capturar el comportamiento del
sequencer bajo carga: subida de getMinimumGasPrice() y aumento del
ratio gasUsed/gasLimit por bloque.

## Lo que observar

| Métrica        | En reposo       | Durante carga         |
|----------------|-----------------|-----------------------|
| Fill%          | ~0%             | Sube según TX_COUNT   |
| L2 Gas(gwei)   | 0.10 gwei       | Puede subir si hay congestión |
| L2 Block       | +6 por snapshot | Ritmo se mantiene (~250ms/bloque) |
| L1 Block       | +2 por snapshot | Sin cambio (L1 no acelera) |

## Observaciones (corrida real — 2026-07-27)

Corrida con `--phase=load` + `Burst.s.sol` (TX_COUNT=80, default) en paralelo real.
Speed limit confirmado vía `ArbGasInfo.getGasAccountingParams()`: **7,000,000 gas/s**.

| Snapshot   | Fill%  | L2 gas price | L2 blocks/3s | Nota                             |
|------------|--------|--------------|--------------|----------------------------------|
| 12:46:21   | 0.30   | 0.10 gwei    | —            | Idle pre-burst                   |
| 12:46:24   | 0.60   | 0.10 gwei    | +7           | Idle                             |
| 12:46:27   | 32.79  | 0.10 gwei    | +8           | **Burst capturado**              |
| 12:46:30   | 0.60   | 0.10 gwei    | +6           | Post-burst, volvió a baseline    |
| 12:46:33   | 0.60   | 0.10 gwei    | +6           | Idle                             |

**Conclusiones:**

1. **Fill% idle ≈ 0.3–0.6 %** — solo txs de sistema (~21k–42k gas/s).

2. **Burst: 32.79% peak** — las 80 txs de `increment()` + el deploy del contrato
   suman ~2,295,000 gas. El sequencer las empaquetó en un único grupo de
   timestamp (un segundo), lo que confirma que `--broadcast` de Forge satura
   la cola del sequencer en ráfaga. Fill real = 2,295,000 / 7,000,000 = **32.8 %**.

3. **L2 gas price no aumentó** — se mantuvo en 0.10 gwei (100,000,000 wei)
   durante todo el test. Arbitrum Nitro ajusta `getMinimumGasPrice()` cuando
   el backlog sostenido supera el speed limit; un pico de un segundo al 32%
   no activa ese mecanismo.

4. **L2 bloquea ~2.2–2.7 bloques/s** (6–8 bloques cada 3 s de poll) —
   consistente con el ~250 ms/bloque del sequencer de devnode.

5. **Bug fix validado:** sin el fix, los bloques sibling del grupo de timestamp
   `0x6a676e29` habrían reportado 0% (deltaSeconds=0). Con el fix,
   la suma real del grupo se calcula correctamente.

> Para ver saturación real (Fill% > 90%) se necesita TX_COUNT ≥ 2000 o un
> contrato con loops de cómputo pesado. Con 80 txs de 26k gas cada una el
> techo teórico es 80 × 26k = 2.08M gas ≈ **29.7%** en el mejor caso
> (todo en un segundo), lo que coincide con el 32.8% observado
> (la diferencia es el gas del deploy, ~200k).

## Recursos
- [Nitro Testnode](https://github.com/OffchainLabs/nitro-testnode)
- [Precompiles Reference](https://docs.arbitrum.io/build-decentralized-apps/precompiles/reference)
- [Gas Estimation on Arbitrum](https://docs.arbitrum.io/build-decentralized-apps/how-to-estimate-gas)

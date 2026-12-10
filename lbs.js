// ==UserScript==
// @name         Little Big Snake · Zoom + contorno + sin nombres de mascotas
// @namespace    arena.lbs.vision.suite
// @version      8.5.0
// @description  Zoom nativo con rueda, contorno nativo (mi gusano + compañeros de equipo y aliados, leídos del estado vivo de la arena), ocultar los nombres de las mascotas y quitar las raíces que tapan el gusano en el agua. Todo se configura en el menú de Tab. Se adapta sola a los cambios de build: localiza las funciones del juego por firma, no por índice.
// @author       Arena.ai
// @match        *://littlebigsnake.com/*
// @match        *://*.littlebigsnake.com/*
// @icon         https://littlebigsnake.com/cdn/img/favicon.png
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

/* ═══════════════════════════════════════════════════════════════════════════
   LITTLE BIG SNAKE · ZOOM NATIVO + CONTORNO NATIVO + SIN NOMBRES DE MASCOTAS
   ───────────────────────────────────────────────────────────────────────────
   Todo se hace parcheando el WebAssembly del cliente (IL2CPP) en memoria,
   justo antes de que Unity lo compile. No se modifica ningún archivo.

   1) ZOOM  · ArenaCameraController.AdviceTime: se multiplica la escala de
      cámara por un global que controla el script (rueda del ratón).

   2) CONTORNO · ArenaSnakeRenderer.UpdateShadowColor: se reutiliza el
      resaltado completo nativo del modo espectador y se elige color/ancho:
         · «Mi gusano y amigos» → tu gusano + tus amigos (IsFriend() del juego),
           tus compañeros de equipo y los aliados al unirte a alguien
         · «Otros jugadores»    → el resto
      El predicado de amigo es el del propio cliente:
      SnakeData.IsFriend() = (_unitFlags & 2) != 0, más el modo de arena
      «solo amigos» (_isAllFriends) que ya usa el renderer. Además se añade
      una función wasm propia (lbsTeamCheck) que compara el nombre y el id del
      gusano con los de tu grupo (ArenaData.playerGroup) y tu party de caza
      (HuntData._partyIds/_partyNames), y su color de minimapa.

      El renderer nativo desviaba a los amigos y aliados a su propia rama de
      color ANTES de llegar a la comprobación de selección; ese desvío se
      anula mientras el contorno del script está activo, de modo que también
      ellos usan el color y el ancho del grupo «Mi gusano y amigos».

   La localización de las funciones del juego es por FIRMA dentro del
   bytecode, no por índice fijo: cuando el cliente se actualiza y mueve las
   funciones de sitio, el script las vuelve a encontrar solo.

   3) NOMBRES DE MASCOTAS · ArenaLabelsController.AddPetLabel: se neutraliza
      para que no se cree la etiqueta de nombre de las mascotas; el nombre del
      gusano (AddSnakeLabel) no se toca. Requiere recargar la página.

   Si el juego se actualiza y alguna firma deja de coincidir, ese parche
   concreto no se aplica, se avisa por consola y el juego sigue funcionando.
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const VERSION = '8.5.0';
  const STORAGE_KEY = 'lbs_vision_suite_v8';
  const PREVIOUS_STORAGE_KEYS = [
    'lbs_native_camera_contour_v7_2',
    'lbs_native_camera_contour_v7_1',
    'lbs_native_camera_contour_v7',
    'lbs_native_camera_clean_v6',
    'lbs_native_camera_clean_v5',
    'lbs_native_camera_scale_v4'
  ];
  // Claves antiguas del script de nombres de mascotas.
  const LEGACY_PET_KEY = 'lbs_hide_pet_names';
  const LEGACY_JUJA_KEY = 'lbs_hide_juja_names';

  /* ───────────── Globals exportados por el parche (zoom / contorno) ───────── */
  const SCALE_EXPORT = 'lbsVisionScale';
  const CONTOUR_ENABLED_EXPORT = 'lbsContourEnabled';
  const CONTOUR_OWN_EXPORT = 'lbsContourOwn';
  const CONTOUR_OTHERS_EXPORT = 'lbsContourOthers';
  const CONTOUR_FRIENDS_EXPORT = 'lbsContourFriends';
  const CONTOUR_OWN_R_EXPORT = 'lbsContourOwnR';
  const CONTOUR_OWN_G_EXPORT = 'lbsContourOwnG';
  const CONTOUR_OWN_B_EXPORT = 'lbsContourOwnB';
  const CONTOUR_OTHERS_R_EXPORT = 'lbsContourOthersR';
  const CONTOUR_OTHERS_G_EXPORT = 'lbsContourOthersG';
  const CONTOUR_OTHERS_B_EXPORT = 'lbsContourOthersB';
  const CONTOUR_OWN_WIDTH_EXPORT = 'lbsContourOwnWidth';
  const CONTOUR_OTHERS_WIDTH_EXPORT = 'lbsContourOthersWidth';
  const TEAM_CHECK_EXPORT = 'lbsTeamCheck';
  const TEAM_REASON_EXPORT = 'lbsTeamReason';
  const ARENA_DATA_EXPORT = 'lbsArenaData';

  /* Índices de funciones: ya NO se fijan a mano.
     Los que había (2.7.24) eran cámara 43376, contorno 43583, CheckUnitFlag
     21697, suelo 43433 y decorados 43070; el build siguiente los movió a
     43379, 43582, 43696(?), 43432 y 43064. Por eso ahora se localizan por
     firma dentro del bytecode (locateNativeFunctions) y solo se usa el
     índice fijo de CheckUnitFlag como último recurso. */
  const CHECK_UNIT_FLAG_INDEX = 21697;
  const DECOR_ALLOWED_EXPORT = 'lbsDecorAllowed';

  const MIN_VIEW = 5;
  const MAX_VIEW = 200;
  const VIEW_STEP = 5;
  const MIN_CONTOUR_WIDTH = 0;
  const MAX_CONTOUR_WIDTH = 8;          // ← antes 100
  const DEFAULT_CONTOUR_WIDTH = 2;
  const WASM_MIN_SIZE = 60_000_000;
  const HOOK_MARK = Symbol.for('lbs.vision.suite.v8');

  /* Helpers wasm propios (compañeros de equipo / aliados) ----------------- */
  /* ══════════════ Helpers wasm · compañeros de equipo / aliados ══════════════
     Genera dos funciones WebAssembly nuevas que se añaden al módulo:

       · lbsStrEqual(a, b) -> i32   (i32, i32) -> i32
         Compara dos System.String de IL2CPP (largo en +0x8, UTF-16LE en +0xC).
         Devuelve 0 si alguno es nulo o si el nombre está vacío.

       · lbsTeamCheck(snake) -> i32   (i32) -> i32
         Dice si un SnakeData es compañero de equipo o aliado, con el estado
         vivo de la arena (no con una lista fija de nombres):
           1. playerName (+0x114) está en ArenaData.playerGroup.names (+0x1C)
           2. su id está en HuntData._partyIds (+0x64 → +0x1C)
           3. su playerName está en HuntData._partyNames (+0x20)
           4. comparte color con mi gusano en el minimapa (+0x44)
           5. la tabla de posiciones (+0x4C) marca su fila como amiga (bit 2)
           6. ese mismo amigo aparece con su nombre (ids renacidos)
           7. ese mismo amigo aparece con su skin, si es exclusiva
           8. ArenaData.IsAllFriends (+0x9C): partida declarada «todos amigos»

     `callTargetIndex` es el índice absoluto de lbsStrEqual dentro del módulo
     (imports + nº de funciones previas). Se incluye un verificador de pila y
     tipos para no emitir bytecode inválido. */

  function buildTeamHelpers(staticAddress, callTargetIndex, arenaGlobalIndex, options) {
    const ADDRESS = staticAddress >>> 0;
    const STR_EQUALS_INDEX = callTargetIndex >>> 0;
    const ARENA_GLOBAL = arenaGlobalIndex >>> 0;
    // Índice de Dictionary.ContainsKey del propio juego, necesario para que el
    // filtro de decorados siga aceptando los tipos que sí queremos.
    const DICT_INDEX = ((options && options.dictionaryIndex !== undefined)
      ? options.dictionaryIndex : 43468) >>> 0;

    const OPCODES = {
      'i32.const': 0x41, 'i32.load': 0x28, 'i32.load16_u': 0x2F, 'i32.load8_u': 0x2D,
      'local.get': 0x20, 'local.set': 0x21, 'local.tee': 0x22,
      'i32.eqz': 0x45, 'i32.eq': 0x46, 'i32.ne': 0x47, 'i32.gt_u': 0x4B, 'i32.le_u': 0x4D, 'i32.ge_u': 0x4F, 'i32.lt_u': 0x49,
      'i32.mul': 0x6C, 'i32.add': 0x6A, 'i32.or': 0x72, 'i32.and': 0x71, 'i32.shl': 0x74,
      'i32.sub': 0x6B,
      'if': 0x04, 'else': 0x05, 'end': 0x0B,
      'block': 0x02, 'loop': 0x03, 'br': 0x0C, 'br_if': 0x0D,
      'return': 0x0F, 'call': 0x10, 'nop': 0x01, 'global.get': 0x23
    };

    // i32.const usa LEB128 *con signo*: 64 sin esto se emitía como -64.
    const sleb = value => {
      const output = [];
      let remaining = value | 0;
      for (let count = 0; count < 5; count++) {
        let byte = remaining & 0x7F;
        remaining >>= 7;
        const done = (remaining === 0 && (byte & 0x40) === 0) ||
          (remaining === -1 && (byte & 0x40) !== 0);
        if (!done) byte |= 0x80;
        output.push(byte);
        if (done) break;
      }
      return output;
    };

    const uleb = value => {
      const output = [];
      let remaining = Math.floor(value) >>> 0;
      do {
        let byte = remaining % 128;
        remaining = Math.floor(remaining / 128);
        if (remaining) byte |= 0x80;
        output.push(byte);
      } while (remaining);
      return output;
    };

    /* Expande las marcas ['signal', bit]:
         - modo 'bool': devuelve 1 en cuanto una señal coincide (contorno).
         - modo 'bits': acumula las señales en el local 22 (diagnóstico). */
    function expandSignals(program, mode) {
      const output = [];
      for (const [name, argument] of program) {
        if (name === 'signal') {
          if (mode === 'bool') {
            output.push(['i32.const', 1], ['return']);
          } else {
            output.push(
              ['local.get', 22], ['i32.const', argument], ['i32.or'], ['local.set', 22]
            );
          }
        } else if (name === 'final' ) {
          output.push(mode === 'bool' ? ['i32.const', 0] : ['local.get', 22]);
        } else {
          output.push(argument === undefined ? [name] : [name, argument]);
        }
      }
      return output;
    }

    /* Sustituye etiquetas simbólicas por profundidades numéricas y por el
       índice real de la función llamada. */
    function resolveProgram(program, labels) {
      const resolved = [];
      for (const [name, argument] of program) {
        if (name === 'br' || name === 'br_if') {
          const depth = labels[argument];
          if (depth === undefined) throw new Error(`etiqueta desconocida: ${argument}`);
          resolved.push([name, depth]);
        } else if (name === 'call') {
          if (argument === 'strEquals') resolved.push([name, STR_EQUALS_INDEX]);
          else if (argument === 'dict') resolved.push([name, DICT_INDEX]);
          else throw new Error(`llamada desconocida: ${argument}`);
        } else if (argument === undefined) {
          resolved.push([name]);
        } else {
          resolved.push([name, argument]);
        }
      }
      return resolved;
    }

    /* Verificación de tipos/profundidad de pila antes de emitir. */
    function verify(program, localCount, callParams, callArities) {
      const stack = [];
      const frames = [{ kind: 'func', height: 0, unreachable: false }];
      const current = () => frames[frames.length - 1];
      const popValue = () => {
        const frame = current();
        if (frame.unreachable && stack.length <= frame.height) return 'i32';
        if (!stack.length) throw new Error('pila vacía');
        return stack.pop();
      };
      const pushValue = () => {
        const frame = current();
        if (frame.unreachable && stack.length < frame.height) return;
        stack.push('i32');
      };

      for (let index = 0; index < program.length; index++) {
        const instruction = program[index];
        const name = instruction[0];
        const argument = instruction[1];
        try {
          switch (name) {
            case 'i32.const': pushValue(); break;
            case 'global.get': pushValue(); break;
            case 'local.get':
              if (argument < 0 || argument >= localCount) {
                throw new Error(`local.get inválido: ${argument}`);
              }
              pushValue();
              break;
            case 'local.set': popValue(); break;
            case 'local.tee': popValue(); pushValue(); break;
            case 'i32.load': case 'i32.load16_u': case 'i32.load8_u':
              popValue(); pushValue(); break;
            case 'i32.eqz': popValue(); pushValue(); break;
            case 'i32.eq': case 'i32.ne': case 'i32.ge_u': case 'i32.gt_u': case 'i32.le_u': case 'i32.lt_u': case 'i32.mul':
            case 'i32.add': case 'i32.or': case 'i32.and': case 'i32.sub': case 'i32.shl':
              popValue(); popValue(); pushValue();
              break;
            case 'call': {
              const arity = (callArities && callArities[argument] !== undefined)
                ? callArities[argument]
                : callParams;
              for (let p = 0; p < arity; p++) popValue();
              pushValue();
              break;
            }
            case 'if':
              if (popValue() !== 'i32') throw new Error('condición no i32');
              frames.push({ kind: 'if', height: stack.length, unreachable: false });
              break;
            case 'else': {
              const frame = current();
              if (frame.kind !== 'if') throw new Error('else fuera de if');
              if (!frame.unreachable && stack.length !== frame.height) {
                throw new Error('else con altura incorrecta');
              }
              stack.length = frame.height;
              frame.unreachable = false;
              break;
            }
            case 'block': case 'loop':
              frames.push({ kind: name, height: stack.length, unreachable: false });
              break;
            case 'end': {
              if (frames.length === 1) {
                if (popValue() !== 'i32') throw new Error('fin de función sin valor');
                if (stack.length !== 0) throw new Error('sobran valores al final');
                if (index !== program.length - 1) throw new Error('instrucciones tras el fin');
                return true;
              }
              const frame = frames.pop();
              if (!frame.unreachable && stack.length !== frame.height) {
                throw new Error(`fin de ${frame.kind} con altura incorrecta`);
              }
              stack.length = frame.height;
              break;
            }
            case 'br': case 'br_if': {
              const target = frames[frames.length - 1 - argument];
              if (!target) throw new Error(`salto fuera de rango: ${argument}`);
              if (name === 'br_if' && popValue() !== 'i32') throw new Error('condición no i32');
              if (stack.length < target.height) throw new Error('salto con pila baja');
              if (name === 'br') {
                stack.length = current().height;
                current().unreachable = true;
              }
              break;
            }
            case 'return':
              if (popValue() !== 'i32') throw new Error('return sin valor');
              stack.length = current().height;
              current().unreachable = true;
              break;
            case 'nop': break;
            default: throw new Error(`operación desconocida: ${name}`);
          }
        } catch (error) {
          throw new Error(`${error.message} (operación ${index}: ${name})`);
        }
      }
      throw new Error('falta el end final');
    }

    function encode(program, localTypes) {
      const output = [];
      const groups = [];
      for (let index = 1; index < localTypes.length; index++) {
        const type = localTypes[index];
        const previous = groups[groups.length - 1];
        if (previous && previous.type === type) previous.count++;
        else groups.push({ type, count: 1 });
      }
      output.push(...uleb(groups.length));
      for (const group of groups) output.push(...uleb(group.count), group.type);
      for (const instruction of program) {
        const name = instruction[0];
        const argument = instruction[1];
        output.push(OPCODES[name]);
        if (name === 'block' || name === 'loop' || name === 'if') {
          output.push(0x40); // blocktype vacío
        } else if (name === 'i32.const') output.push(...sleb(argument));
        else if (name === 'global.get') output.push(...uleb(argument));
        else if (name === 'i32.load') output.push(0x02, ...uleb(argument || 0));
        else if (name === 'i32.load16_u') output.push(0x01, ...uleb(argument || 0));
        else if (name === 'i32.load8_u') output.push(0x00, ...uleb(argument || 0));
        else if (['local.get', 'local.set', 'local.tee', 'br', 'br_if', 'call']
          .includes(name)) output.push(...uleb(argument));
      }
      return Uint8Array.from(output);
    }

    /* ────────────────────────── lbsStrEqual ────────────────────────── */
    const strEqualsProgram = [
      ['local.get', 0], ['i32.eqz'],
      ['local.get', 1], ['i32.eqz'],
      ['i32.or'],
      ['if'], ['i32.const', 0], ['return'], ['end'],

      ['local.get', 0], ['i32.load', 8], ['local.tee', 2],     // len = a.length
      ['i32.eqz'],
      ['if'], ['i32.const', 0], ['return'], ['end'],
      // Los nombres legítimos son cortos: descarta punteros que no son cadenas
      // (si no, el recorrido se iría fuera de la memoria y abortaría el frame).
      ['local.get', 2], ['i32.const', 64], ['i32.ge_u'],
      ['if'], ['i32.const', 0], ['return'], ['end'],

      ['local.get', 1], ['i32.load', 8], ['local.get', 2], ['i32.ne'],
      ['if'], ['i32.const', 0], ['return'], ['end'],

      ['i32.const', 0], ['local.set', 3],
      ['block'], ['loop'],
        ['local.get', 3], ['local.get', 2], ['i32.ge_u'], ['br_if', 'outer'],
        ['local.get', 0], ['i32.const', 12], ['i32.add'],
        ['local.get', 3], ['i32.const', 2], ['i32.mul'], ['i32.add'],
        ['i32.load16_u', 0],
        ['local.get', 1], ['i32.const', 12], ['i32.add'],
        ['local.get', 3], ['i32.const', 2], ['i32.mul'], ['i32.add'],
        ['i32.load16_u', 0],
        ['i32.ne'],
        ['if'], ['i32.const', 0], ['return'], ['end'],
        ['local.get', 3], ['i32.const', 1], ['i32.add'], ['local.set', 3],
        ['br', 'inner'],
      ['end'], ['end'],
      ['i32.const', 1],
      ['end']
    ];

    /* ───────────────────────── lbsTeamCheck ───────────────────────── */
    const teamCheckProgram = [
      // gusano nulo → 0
      ['local.get', 0], ['i32.eqz'],
      ['if'], ['i32.const', 0], ['return'], ['end'],
      // name = snake.playerName; nulo o vacío → 0 (lo filtra strEquals)
      ['local.get', 0], ['i32.load', 0x114], ['local.tee', 1],
      ['i32.eqz'],
      ['if'], ['i32.const', 0], ['return'], ['end'],
      // ArenaData: primero el global que ArenaData.AdviceTime actualiza cada
      // fotograma (siempre apunta a la arena viva); si está a cero se usa la
      // cadena estática como respaldo.
      ['global.get', ARENA_GLOBAL], ['local.tee', 4],
      ['i32.eqz'],
      ['if'],
        // manager = M[estática]; nulo → 0
        ['i32.const', ADDRESS], ['i32.load', 0], ['local.tee', 2],
        ['i32.eqz'],
        ['if'], ['i32.const', 0], ['return'], ['end'],
        // arena = manager + 0x5C
        ['local.get', 2], ['i32.load', 0x5C], ['local.tee', 3],
        ['i32.eqz'],
        ['if'], ['i32.const', 0], ['return'], ['end'],
        // arenaData = arena + 0x4C
        ['local.get', 3], ['i32.load', 0x4C], ['local.tee', 4],
        ['i32.eqz'],
        ['if'], ['i32.const', 0], ['return'], ['end'],
      ['end'],

      // ── 1) ArenaData.playerGroup.names ──
      ['local.get', 4], ['i32.load', 0x14], ['local.tee', 5],
      ['if'],
        ['local.get', 5], ['i32.load', 0x1C], ['local.tee', 6],   // names
        ['if'],
          ['local.get', 6], ['i32.load', 8], ['local.tee', 7],    // items
          ['if'],
            ['local.get', 6], ['i32.load', 12], ['local.tee', 8], // count
            ['i32.const', 200], ['i32.gt_u'],
            ['if'], ['i32.const', 0], ['local.set', 8], ['end'],
            ['local.get', 8],
            ['if'],
              ['i32.const', 0], ['local.set', 9],
              ['block'], ['loop'],
                ['local.get', 9], ['local.get', 8], ['i32.ge_u'], ['br_if', 'groupOuter'],
                ['local.get', 7], ['i32.const', 16], ['i32.add'],
                ['local.get', 9], ['i32.const', 4], ['i32.mul'], ['i32.add'],
                ['i32.load', 0],
                ['local.get', 1], ['call', 'strEquals'],
                ['if'], ['signal', 1], ['end'],
                ['local.get', 9], ['i32.const', 1], ['i32.add'], ['local.set', 9],
                ['br', 'groupInner'],
              ['end'], ['end'],
            ['end'],
          ['end'],
        ['end'],
      ['end'],

      // ── 2) HuntData._partyIds (ids de la party, sin depender del nombre) ──
      ['local.get', 4], ['i32.load', 0x64], ['local.tee', 10],    // huntData
      ['if'],
        ['local.get', 10], ['i32.load', 0x1C], ['local.tee', 11], // _partyIds
        ['if'],
          ['local.get', 11], ['i32.load', 12], ['local.tee', 8],  // length
          ['i32.const', 200], ['i32.gt_u'],
          ['if'], ['i32.const', 0], ['local.set', 8], ['end'],
          ['local.get', 8],
          ['if'],
            ['local.get', 11], ['i32.const', 16], ['i32.add'], ['local.set', 7],
            ['i32.const', 0], ['local.set', 9],
            ['block'], ['loop'],
              ['local.get', 9], ['local.get', 8], ['i32.ge_u'], ['br_if', 'partyOuter'],
              ['local.get', 7],
              ['local.get', 9], ['i32.const', 2], ['i32.mul'], ['i32.add'],
              ['i32.load16_u', 0],
              ['local.get', 0], ['i32.load16_u', 12],
              ['i32.eq'],
              ['if'], ['signal', 2], ['end'],
              ['local.get', 9], ['i32.const', 1], ['i32.add'], ['local.set', 9],
              ['br', 'partyInner'],
            ['end'], ['end'],
          ['end'],
        ['end'],
      ['end'],

      // ── 3) HuntData._partyNames ──
      ['local.get', 4], ['i32.load', 0x64], ['local.tee', 10],    // huntData
      ['if'],
        ['local.get', 10], ['i32.load', 0x20], ['local.tee', 11], // _partyNames
        ['if'],
          ['local.get', 11], ['i32.load', 12], ['local.tee', 8],  // length
          ['i32.const', 200], ['i32.gt_u'],
          ['if'], ['i32.const', 0], ['local.set', 8], ['end'],
          ['local.get', 8],
          ['if'],
            ['local.get', 11], ['i32.const', 16], ['i32.add'], ['local.set', 7],
            ['i32.const', 0], ['local.set', 9],
            ['block'], ['loop'],
              ['local.get', 9], ['local.get', 8], ['i32.ge_u'], ['br_if', 'partyOuter'],
              ['local.get', 7],
              ['local.get', 9], ['i32.const', 4], ['i32.mul'], ['i32.add'],
              ['i32.load', 0],
              ['local.get', 1], ['call', 'strEquals'],
              ['if'], ['signal', 4], ['end'],
              ['local.get', 9], ['i32.const', 1], ['i32.add'], ['local.set', 9],
              ['br', 'partyInner'],
            ['end'], ['end'],
          ['end'],
        ['end'],
      ['end'],

      // ── 4) mismo color en el minimapa (así marca el juego a los equipos) ──
      ['local.get', 4], ['i32.load', 0x6C], ['local.tee', 10],     // snakesData
      ['if'],
        ['local.get', 10], ['i32.load', 0x14], ['local.tee', 10],  // playerSnake
        ['if'],
          ['local.get', 4], ['i32.load', 0x44], ['local.tee', 11], // minimapa
          ['if'],
            ['local.get', 11], ['i32.load', 0x14], ['local.tee', 11], // Color32[]
            ['if'],
              ['local.get', 11], ['i32.load', 12], ['local.tee', 8],  // length
              ['i32.const', 4096], ['i32.gt_u'],
              ['if'], ['i32.const', 0], ['local.set', 8], ['end'],
              ['local.get', 8],
              ['if'],
                ['local.get', 10], ['i32.load16_u', 12], ['local.tee', 6], // id propio
                ['local.get', 8], ['i32.lt_u'], ['if'],
                  ['local.get', 0], ['i32.load16_u', 12], ['local.tee', 7], // id candidato
                  ['local.get', 8], ['i32.lt_u'], ['if'],
                    ['local.get', 11], ['i32.const', 16], ['i32.add'], ['local.set', 5],
                    ['local.get', 5], ['local.get', 6], ['i32.const', 2], ['i32.shl'],
                    ['i32.add'], ['i32.load', 0],
                    ['local.tee', 3], ['i32.eqz'],
                    ['if'], ['i32.const', 0], ['return'], ['end'],
                    ['local.get', 5], ['local.get', 7], ['i32.const', 2], ['i32.shl'],
                    ['i32.add'], ['i32.load', 0],
                    ['local.get', 3], ['i32.eq'],
                    ['if'], ['signal', 8], ['end'],
                  ['end'],
                ['end'],
              ['end'],
            ['end'],
          ['end'],
        ['end'],
      ['end'],

      // ── 5) tabla de posiciones: el bit de amigo lo pone el servidor ──
      // Un solo recorrido saca cuatro datos: si tengo fila, si esa fila es de
      // amigo, si hay fila amiga con mi nombre (ids renacidos) y si hay fila
      // amiga con mi skin (cuando el nombre no se puede leer).
      ['local.get', 4], ['i32.load', 0x4C], ['local.tee', 12],      // topData
      ['if'],
        ['local.get', 12], ['i32.load', 0x1C], ['local.tee', 13],   // filas
        ['if'],
          ['local.get', 13], ['i32.load', 12], ['local.tee', 8],    // cantidad
          ['i32.const', 200], ['i32.gt_u'],
          ['if'], ['i32.const', 0], ['local.set', 8], ['end'],
          ['local.get', 13], ['i32.const', 16], ['i32.add'], ['local.set', 14],
          ['local.get', 0], ['i32.load16_u', 12], ['local.set', 15], // id propio
          ['local.get', 0], ['i32.load8_u', 0x90], ['local.set', 20], // mi skin
          ['i32.const', 0], ['local.set', 9],
          ['block'], ['loop'],
            ['local.get', 9], ['local.get', 8], ['i32.ge_u'], ['br_if', 'topOuter'],
            ['local.get', 14],
            ['local.get', 9], ['i32.const', 4], ['i32.mul'], ['i32.add'],
            ['i32.load', 0], ['local.tee', 7],
            ['if'],
              // ¿es mi fila? (mismo id de gusano)
              ['local.get', 7], ['i32.load16_u', 0x26],
              ['local.get', 15], ['i32.eq'],
              ['if'],
                ['i32.const', 1], ['local.set', 16],
                ['local.get', 7], ['i32.load8_u', 0x18], ['i32.const', 2], ['i32.and'],
                ['if'], ['i32.const', 1], ['local.set', 17], ['end'],
              ['end'],
              // cuántas filas de la tabla comparten esta skin: la pista de
              // skin sólo vale si es exclusiva de un amigo
              ['local.get', 20],
              ['if'],
                ['local.get', 7], ['i32.load8_u', 0x19],
                ['local.get', 20], ['i32.eq'],
                ['if'],
                  ['local.get', 21], ['i32.const', 1], ['i32.add'], ['local.set', 21],
                ['end'],
              ['end'],
              // ¿la fila está marcada como amiga por el servidor?
              ['local.get', 7], ['i32.load8_u', 0x18], ['i32.const', 2], ['i32.and'],
              ['if'],
                ['local.get', 7], ['i32.load', 0x20],                 // nickname
                ['local.get', 1], ['call', 'strEquals'],
                ['if'], ['i32.const', 1], ['local.set', 18], ['end'],
                ['local.get', 20],
                ['if'],
                  ['local.get', 7], ['i32.load8_u', 0x19],
                  ['local.get', 20], ['i32.eq'],
                  ['if'], ['i32.const', 1], ['local.set', 19], ['end'],
                ['end'],
              ['end'],
            ['end'],
            ['local.get', 9], ['i32.const', 1], ['i32.add'], ['local.set', 9],
            ['br', 'topInner'],
          ['end'], ['end'],
        ['end'],
      ['end'],
      ['local.get', 17], ['if'], ['signal', 16], ['end'],
      ['local.get', 18], ['if'], ['signal', 32], ['end'],
      // la skin sólo decide cuando el id no aparece en la tabla y esa skin es
      // exclusiva entre los jugadores listados (si no, sería una coincidencia)
      ['local.get', 19],
      ['local.get', 16], ['i32.eqz'], ['i32.and'],
      ['local.get', 21], ['i32.const', 1], ['i32.eq'], ['i32.and'],
      ['if'], ['signal', 64], ['end'],


      // ── 7) ArenaData.IsAllFriends: partida declarada «todos amigos» ──
      ['local.get', 4], ['i32.load8_u', 0x9C],
      ['if'], ['signal', 128], ['end'],

      ['final'],
      ['end']
    ];


    /* ──────────────── lbsDecorAllowed: filtro de decorados ────────────────
       Misma firma que ArenaSkinGroundDecorationsData.IsValidDecorationType
       (this, tipo, extra) -> bool. Devuelve 0 para las raíces (4 = costa,
       5 = tierra) y delega en el diccionario del juego para el resto. */
    const decorProgram = [
      ['local.get', 1], ['i32.const', 4], ['i32.eq'],
      ['if'], ['i32.const', 0], ['return'], ['end'],
      ['local.get', 1], ['i32.const', 5], ['i32.eq'],
      ['if'], ['i32.const', 0], ['return'], ['end'],
      ['local.get', 0], ['i32.load', 8],
      ['local.get', 1],
      ['i32.const', 0],
      ['call', 'dict'],
      ['end']
    ];

    // Tipos de locales: índice 0 = parámetro; el resto, i32.
    const strEqualsLocals = [0x7F, 0x7F, 0x7F, 0x7F];
    const decorLocals = [0x7F, 0x7F, 0x7F];
    const teamCheckLocals = [0x7F, 0x7F, 0x7F, 0x7F, 0x7F, 0x7F, 0x7F,
      0x7F, 0x7F, 0x7F, 0x7F, 0x7F, 0x7F, 0x7F, 0x7F, 0x7F,
      0x7F, 0x7F, 0x7F, 0x7F, 0x7F, 0x7F];
    const teamReasonLocals = [...teamCheckLocals, 0x7F];

    // Dentro del bucle la profundidad 0 es el `loop` y la 1 el `block` que lo
    // envuelve: saltar a 1 sale del recorrido (break).
    const strEqualsLabels = { inner: 0, outer: 1 };
    const teamCheckLabels = {
      groupInner: 0, groupOuter: 1, partyInner: 0, partyOuter: 1,
      topInner: 0, topOuter: 1
    };

    const strEqualsResolved = resolveProgram(strEqualsProgram, strEqualsLabels);
    const teamCheckResolved = resolveProgram(expandSignals(teamCheckProgram, 'bool'), teamCheckLabels);
    const teamReasonResolved = resolveProgram(expandSignals(teamCheckProgram, 'bits'), teamCheckLabels);
    const decorResolved = resolveProgram(decorProgram, {});

    verify(strEqualsResolved, strEqualsLocals.length, 0);
    verify(teamCheckResolved, teamCheckLocals.length, 2);
    verify(teamReasonResolved, teamReasonLocals.length, 2);
    verify(decorResolved, decorLocals.length, 0, { [DICT_INDEX]: 3 });

    return {
      address: ADDRESS,
      strEqualsBody: encode(strEqualsResolved, strEqualsLocals),
      teamCheckBody: encode(teamCheckResolved, teamCheckLocals),
      teamReasonBody: encode(teamReasonResolved, teamReasonLocals),
      decorAllowedBody: encode(decorResolved, decorLocals)
    };
  }

  /* Cuerpos de reserva: si no se localiza la firma de ArenaData, el chequeo
     simplemente devuelve 0 y el resto del parche sigue funcionando. */
  function buildTeamHelperStubs() {
    return {
      address: 0,
      strEqualsBody: Uint8Array.from([0x00, 0x41, 0x00, 0x0B]),
      teamCheckBody: Uint8Array.from([0x00, 0x41, 0x00, 0x0B]),
      teamReasonBody: Uint8Array.from([0x00, 0x41, 0x00, 0x0B]),
      decorAllowedBody: Uint8Array.from([0x00, 0x41, 0x00, 0x0B])
    };
  }

  /* Firmas del zoom ------------------------------------------------------- */
  // El multiplicador se inserta después de los cálculos propios del juego
  // (viewer/binocular y mascotas), justo antes de actualizar _currentScale.
  const ADVICE_TIME_SIGNATURE = new Uint8Array([
    0x20, 0x08,
    0x20, 0x00,
    0x2A, 0x02, 0x18,
    0x22, 0x0A,
    0x93,
    0x21, 0x0B
  ]);

  /* Firmas del contorno --------------------------------------------------- */
  const NATIVE_SELECTED_READ = new Uint8Array([
    0x20, 0x00,       // local.get this
    0x2D, 0x00, 0x24  // i32.load8_u isSelected (0x24)
  ]);
  const NATIVE_ALL_FRIENDS_READ = new Uint8Array([
    0x20, 0x00,             // local.get this
    0x2D, 0x00, 0x84, 0x01  // i32.load8_u _isAllFriends (0x84)
  ]);
  // Ramas que el renderer evalúa ANTES de la selección. Si el gusano tiene
  // hasAlliaes o el bit de amigo del servidor, el juego se va a su color
  // nativo de amigos y nunca llega a nuestro parche. Se «desactivan» solo
  // mientras nuestro contorno está activo, para que caigan en la rama
  // parcheada y usen el color y el ancho del grupo «Mi gusano y amigos».
  const NATIVE_ALLIES_BRANCH = new Uint8Array([
    0x20, 0x00,             // local.get this
    0x28, 0x02, 0x40,       // i32.load _snakeData (0x40)
    0x22, 0x0A,             // local.tee 10
    0x2D, 0x00, 0xBC, 0x01, // i32.load8_u hasAlliaes (0xBC)
    0x0D, 0x00              // br_if 0
  ]);
  const NATIVE_FRIEND_BRANCH_HEAD = new Uint8Array([
    0x20, 0x0A,             // local.get 10 (_snakeData)
    0x41, 0x02,             // i32.const 2 (FLAG amigo)
    0x41, 0x00,             // i32.const 0
    0x10                    // call CheckUnitFlag
  ]);

  const NATIVE_SELECTED_STYLE = new Uint8Array([
    // Color verde de selección: G=0.85, B=0.1, R=0.1; ancho nativo = 2.
    0x43, 0x9A, 0x99, 0x59, 0x3F, 0x21, 0x05,
    0x43, 0xCD, 0xCC, 0xCC, 0x3D, 0x21, 0x03,
    0x43, 0xCD, 0xCC, 0xCC, 0x3D, 0x21, 0x06,
    0x43, 0x00, 0x00, 0x00, 0x40
  ]);

  /* Firmas de las etiquetas de mascotas (build 2.7.24) --------------------- */
  // "??" = byte variable (direcciones e índices que cambian entre builds).
  const MASK_ADD_PET_LABEL =
    '01 02 7f 41 ?? ?? ?? ?? 2d 00 00 45 04 40 41 ?? ?? ?? ?? 10 ?? ?? 41 ?? ?? ?? ?? 10 ?? ?? ' +
    '41 ?? ?? ?? ?? 41 ?? 3a 00 00 0b 20 00 28 02 3c 41 ?? ?? ?? ?? 28 02 00 10 ?? ?? ?? 22 02 ' +
    '20 01 41 ?? 10 ?? ?? ?? 41 ?? ?? ?? ?? 28 02 00 21 03 20 00 28 02 38 22 00 20 00 28 02 10 ' +
    '41 ?? 6a 36 02 10 20 00 28 02 0c 22 01 20 00 28 02 08 22 04 28 02 0c 49 04 40 20 00 20 01 ' +
    '41 ?? 6a 36 02 0c 20 04 20 01 41 ?? 74 6a 20 02 36 02 10 0f 0b 20 00 20 02 20 03 28 02 10 ' +
    '28 02 60 28 02 38 10 ?? ?? 0b';

  const MASK_ADD_JUJA_LABEL =
    '01 02 7f 41 ?? ?? ?? ?? 2d 00 00 45 04 40 41 ?? ?? ?? ?? 10 ?? ?? 41 ?? ?? ?? ?? 10 ?? ?? ' +
    '41 ?? ?? ?? ?? 41 ?? 3a 00 00 0b 20 00 28 02 34 41 ?? ?? ?? ?? 28 02 00 10 ?? ?? ?? 22 02 ' +
    '20 01 41 ?? 10 ?? ?? ?? 41 ?? ?? ?? ?? 28 02 00 21 03 20 00 28 02 30 22 00 20 00 28 02 10 ' +
    '41 ?? 6a 36 02 10 20 00 28 02 0c 22 01 20 00 28 02 08 22 04 28 02 0c 49 04 40 20 00 20 01 ' +
    '41 ?? 6a 36 02 0c 20 04 20 01 41 ?? 74 6a 20 02 36 02 10 0f 0b 20 00 20 02 20 03 28 02 10 ' +
    '28 02 60 28 02 38 10 ?? ?? 0b';

  const PET_LABEL_BODY_SIZE = 160;

  const DEFAULT_CONTOUR_COLOR = '#1ad91a';

  /* ══════════════════════════ utilidades ══════════════════════════ */

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const toNumber = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const normalizeHexColor = (value, fallback = DEFAULT_CONTOUR_COLOR) => {
    const text = String(value || '').trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(text) ? text : fallback;
  };
  const hexToRgbUnit = value => {
    const color = normalizeHexColor(value);
    return [
      Number.parseInt(color.slice(1, 3), 16) / 255,
      Number.parseInt(color.slice(3, 5), 16) / 255,
      Number.parseInt(color.slice(5, 7), 16) / 255
    ];
  };
  const parseMask = text => text.trim().split(/\s+/).map(token =>
    token === '??' ? -1 : Number.parseInt(token, 16)
  );

  const PET_TARGETS = {
    pets: {
      key: 'pets',
      mask: parseMask(MASK_ADD_PET_LABEL)
    },
    jujas: {
      key: 'jujas',
      mask: parseMask(MASK_ADD_JUJA_LABEL)
    }
  };

  /* ══════════════════════════ ajustes ══════════════════════════ */

  function loadSettings() {
    const defaults = {
      viewPercent: 100,
      zoomWheelEnabled: true,
      hidePetNames: true,
      hideJujaNames: false,
      hideWaterRoots: false,
      contourEnabled: true,
      contourOwn: true,
      contourOthers: true,
      contourFriends: true,
      debugPanel: false,
      contourOwnColor: DEFAULT_CONTOUR_COLOR,
      contourOthersColor: DEFAULT_CONTOUR_COLOR,
      contourOwnWidth: DEFAULT_CONTOUR_WIDTH,
      contourOthersWidth: DEFAULT_CONTOUR_WIDTH
    };
    try {
      let saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!saved) {
        for (const key of PREVIOUS_STORAGE_KEYS) {
          saved = JSON.parse(localStorage.getItem(key) || 'null');
          if (saved) {
            break;
          }
        }
      }
      saved ||= {};

      const legacyPets = localStorage.getItem(LEGACY_PET_KEY);
      const legacyJujas = localStorage.getItem(LEGACY_JUJA_KEY);

      return {
        viewPercent: clamp(toNumber(saved.viewPercent, 100), MIN_VIEW, MAX_VIEW),
        zoomWheelEnabled: 'zoomWheelEnabled' in saved
          ? saved.zoomWheelEnabled !== false
          : saved.wheelEnabled !== false,
        hidePetNames: 'hidePetNames' in saved
          ? saved.hidePetNames !== false
          : (legacyPets === null ? defaults.hidePetNames : legacyPets === '1'),
        hideJujaNames: 'hideJujaNames' in saved
          ? saved.hideJujaNames === true
          : (legacyJujas === null ? defaults.hideJujaNames : legacyJujas === '1'),
        hideWaterRoots: saved.hideWaterRoots === true,
        contourEnabled: 'contourEnabled' in saved ? saved.contourEnabled !== false : true,
        contourOwn: 'contourOwn' in saved ? saved.contourOwn !== false : true,
        contourOthers: 'contourOthers' in saved ? saved.contourOthers !== false : true,
        contourFriends: 'contourFriends' in saved ? saved.contourFriends !== false : true,
        debugPanel: saved.debugPanel === true,
        contourOwnColor: normalizeHexColor(saved.contourOwnColor),
        contourOthersColor: normalizeHexColor(saved.contourOthersColor),
        contourOwnWidth: clamp(
          toNumber(saved.contourOwnWidth, DEFAULT_CONTOUR_WIDTH),
          MIN_CONTOUR_WIDTH,
          MAX_CONTOUR_WIDTH
        ),
        contourOthersWidth: clamp(
          toNumber(saved.contourOthersWidth, DEFAULT_CONTOUR_WIDTH),
          MIN_CONTOUR_WIDTH,
          MAX_CONTOUR_WIDTH
        )
      };
    } catch {
      return defaults;
    }
  }

  const settings = loadSettings();
  let saveTimer = 0;

  function saveSettings() {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      } catch {}
    }, 120);
  }

  const stats = {
    hooksInstalled: false,
    patchAttempted: false,
    patchBuilt: false,
    instanceCaptured: false,
    scaleReady: false,
    contourReady: false,
    petsPatched: false,
    petTargets: [],
    petSkipped: '',
    teamSupport: false,
    teamStatic: 0,
    rootsFilter: false,
    rootsSkipped: '',
    patchError: '',
    zoomError: '',
    contourError: '',
    indices: { camera: -1, shadow: -1, checkUnitFlag: -1, groundUpdate: -1, decorValid: -1 }
  };

  let visionScaleGlobal = null;
  let gameInstance = null;
  let contourEnabledGlobal = null;
  let contourOwnGlobal = null;
  let contourOthersGlobal = null;
  let contourFriendsGlobal = null;
  const contourColorGlobals = {
    ownR: null, ownG: null, ownB: null,
    othersR: null, othersG: null, othersB: null
  };
  const contourWidthGlobals = { own: null, others: null };

  let menuOpen = false;
  let contourPanelOpen = false;
  let namesPanelOpen = false;
  let reloadNeeded = false;
  let toastTimer = 0;

  /* ══════════════════════ utilidades WebAssembly ══════════════════════ */

  function readUleb(bytes, position) {
    let value = 0;
    let multiplier = 1;
    let cursor = position;
    for (let count = 0; count < 10; count++) {
      if (cursor >= bytes.length) {
        throw new Error('ULEB128 truncado');
      }
      const byte = bytes[cursor++];
      value += (byte & 0x7F) * multiplier;
      if ((byte & 0x80) === 0) {
        return { value, next: cursor };
      }
      multiplier *= 128;
    }
    throw new Error('ULEB128 inválido');
  }

  function encodeUleb(value) {
    let remaining = Math.floor(value);
    const output = [];
    do {
      let byte = remaining % 128;
      remaining = Math.floor(remaining / 128);
      if (remaining) {
        byte |= 0x80;
      }
      output.push(byte);
    } while (remaining);
    return new Uint8Array(output);
  }

  function skipName(bytes, position) {
    const length = readUleb(bytes, position);
    const next = length.next + length.value;
    if (next > bytes.length) {
      throw new Error('Nombre WebAssembly truncado');
    }
    return next;
  }

  function skipLimits(bytes, position) {
    const flags = readUleb(bytes, position);
    const minimum = readUleb(bytes, flags.next);
    let next = minimum.next;
    if (flags.value & 1) {
      next = readUleb(bytes, next).next;
    }
    return next;
  }

  function parseSections(bytes) {
    if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 ||
        bytes[2] !== 0x73 || bytes[3] !== 0x6D) {
      return null;
    }
    const sections = [];
    let position = 8;
    while (position < bytes.length) {
      const idPosition = position;
      const id = bytes[position++];
      const size = readUleb(bytes, position);
      const payloadStart = size.next;
      const payloadEnd = payloadStart + size.value;
      if (payloadEnd > bytes.length) {
        throw new Error(`Sección WebAssembly ${id} truncada`);
      }
      sections.push({ id, idPosition, payloadStart, payloadEnd });
      position = payloadEnd;
    }
    return sections;
  }

  function findSection(sections, id) {
    return sections.find(section => section.id === id) || null;
  }

  function countImportedFunctionsAndGlobals(bytes, section) {
    const countInfo = readUleb(bytes, section.payloadStart);
    let position = countInfo.next;
    let functions = 0;
    let globals = 0;
    for (let index = 0; index < countInfo.value; index++) {
      position = skipName(bytes, position);
      position = skipName(bytes, position);
      const kind = bytes[position++];
      if (kind === 0) {
        position = readUleb(bytes, position).next;
        functions++;
      } else if (kind === 1) {
        position++;
        position = skipLimits(bytes, position);
      } else if (kind === 2) {
        position = skipLimits(bytes, position);
      } else if (kind === 3) {
        position += 2;
        globals++;
      } else if (kind === 4) {
        position = readUleb(bytes, position).next;
        position = readUleb(bytes, position).next;
      } else {
        throw new Error(`Import WebAssembly desconocido: ${kind}`);
      }
    }
    return { functions, globals };
  }

  function getInstructionStart(bytes, bodyStart) {
    const groupCount = readUleb(bytes, bodyStart);
    let position = groupCount.next;
    for (let index = 0; index < groupCount.value; index++) {
      position = readUleb(bytes, position).next;
      position++;
    }
    return position;
  }

  /** Localiza un cuerpo de función por su índice absoluto (imports incluidos). */
  function locateBody(bytes, codeInfo, importedFunctions, functionIndex) {
    const target = functionIndex - importedFunctions;
    if (target < 0 || target >= codeInfo.value) {
      return null;
    }
    let position = codeInfo.next;
    for (let index = 0; index <= target; index++) {
      const sizeInfo = readUleb(bytes, position);
      const bodyStart = sizeInfo.next;
      const bodyEnd = bodyStart + sizeInfo.value;
      if (index === target) {
        return {
          bodySizePosition: position,
          bodyStart,
          bodyEnd,
          instructionStart: getInstructionStart(bytes, bodyStart)
        };
      }
      position = bodyEnd;
    }
    return null;
  }

  /** Type index que usa una función ya existente del módulo. */
  function findFunctionTypeIndex(bytes, functionSection, importedFunctions, functionIndex) {
    const count = readUleb(bytes, functionSection.payloadStart);
    const target = functionIndex - importedFunctions;
    if (target < 0 || target >= count.value) {
      return -1;
    }
    let position = count.next;
    for (let index = 0; index <= target; index++) {
      const info = readUleb(bytes, position);
      if (index === target) {
        return info.value;
      }
      position = info.next;
    }
    return -1;
  }

  /** Índice de Dictionary.ContainsKey usado por IsValidDecorationType. */
  function readDictionaryIndex(bytes, body) {
    const pattern = new Uint8Array([0x20, 0x00, 0x28, 0x02, 0x08, 0x20, 0x01, 0x41, 0x00, 0x10]);
    const position = findPattern(bytes, body.instructionStart, body.bodyEnd, pattern);
    if (position < 0) {
      return -1;
    }
    return readUleb(bytes, position + pattern.length).value;
  }

  function findPattern(bytes, start, end, pattern) {
    let found = -1;
    for (let position = start; position <= end - pattern.length; position++) {
      let matches = true;
      for (let offset = 0; offset < pattern.length; offset++) {
        if (bytes[position + offset] !== pattern[offset]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        if (found !== -1) {
          throw new Error('Firma ambigua');
        }
        found = position;
      }
    }
    return found;
  }

  function findAllPatterns(bytes, start, end, pattern) {
    const positions = [];
    for (let position = start; position <= end - pattern.length; position++) {
      let matches = true;
      for (let offset = 0; offset < pattern.length; offset++) {
        if (bytes[position + offset] !== pattern[offset]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        positions.push(position);
        position += pattern.length - 1;
      }
    }
    return positions;
  }

  /** Primera aparición de una firma dentro de [start, end), con salto rápido. */
  function indexOfPattern(bytes, start, end, pattern) {
    const first = pattern[0];
    const last = end - pattern.length;
    let position = start;
    while (position <= last) {
      const hit = bytes.indexOf(first, position);
      if (hit < 0 || hit > last) {
        return -1;
      }
      let matches = true;
      for (let offset = 1; offset < pattern.length; offset++) {
        if (bytes[hit + offset] !== pattern[offset]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        return hit;
      }
      position = hit + 1;
    }
    return -1;
  }

  /** Todas las apariciones de la firma dentro de [start, end). */
  function indexOfAll(bytes, start, end, pattern) {
    const found = [];
    let position = start;
    for (;;) {
      const hit = indexOfPattern(bytes, position, end, pattern);
      if (hit < 0) {
        return found;
      }
      found.push(hit);
      position = hit + 1;
    }
  }

  /* ══════════ localización de las funciones del juego por firma ══════════
     Cada build mueve los índices de función (en 2.7.24 la cámara era 43376 y
     en el build siguiente 43379). Los números fijos dejan de servir, así que
     las funciones se buscan por el contenido de su cuerpo:

       · cámara   → la firma del multiplicador de escala en AdviceTime
       · contorno → el bloque de color/ancho nativo de UpdateShadowColor
       · raíces   → la llamada IsValidDecorationType(...) dentro del Update
                    del suelo, comprobando que el destino consulta un Dictionary

     Devuelve -1 en lo que no encuentre; el parche correspondiente se omite. */
  function locateNativeFunctions(bytes, codeCountInfo, importedFunctions, wantRoots) {
    const located = {
      camera: -1,
      shadow: -1,
      checkUnitFlag: -1,
      groundUpdate: -1,
      decorValid: -1,
      decorCall: -1,
      cameraHits: 0,
      shadowHits: 0
    };
    const decorHead = new Uint8Array([0x20, 0x05, 0x20, 0x02, 0x41, 0x00, 0x10]);
    const dictLookup = new Uint8Array([0x20, 0x00, 0x28, 0x02, 0x08, 0x20, 0x01, 0x41, 0x00, 0x10]);
    const cameraHits = [];
    const shadowHits = [];
    const decorCalls = [];

    let position = codeCountInfo.next;
    for (let bodyIndex = 0; bodyIndex < codeCountInfo.value; bodyIndex++) {
      const sizeInfo = readUleb(bytes, position);
      const bodyStart = sizeInfo.next;
      const bodyEnd = bodyStart + sizeInfo.value;
      const functionIndex = importedFunctions + bodyIndex;

      if (indexOfPattern(bytes, bodyStart, bodyEnd, ADVICE_TIME_SIGNATURE) >= 0) {
        cameraHits.push(functionIndex);
      }
      if (indexOfPattern(bytes, bodyStart, bodyEnd, NATIVE_SELECTED_STYLE) >= 0) {
        shadowHits.push(functionIndex);
      }
      if (wantRoots) {
        for (const hit of indexOfAll(bytes, bodyStart, bodyEnd, decorHead)) {
          const target = readUleb(bytes, hit + decorHead.length).value;
          decorCalls.push({ caller: functionIndex, offset: hit, target });
        }
      }
      position = bodyEnd;
    }

    located.cameraHits = cameraHits.length;
    located.shadowHits = shadowHits.length;
    if (cameraHits.length === 1) {
      located.camera = cameraHits[0];
    }
    if (shadowHits.length === 1) {
      located.shadow = shadowHits[0];
      // CheckUnitFlag viaja como destino de la llamada de la rama nativa
      // de amigos: se lee del propio bytecode en vez de fijarlo a mano.
      const body = locateBody(bytes, codeCountInfo, importedFunctions, located.shadow);
      if (body) {
        const branch = indexOfPattern(
          bytes, body.instructionStart, body.bodyEnd, NATIVE_FRIEND_BRANCH_HEAD
        );
        if (branch >= 0) {
          located.checkUnitFlag = readUleb(bytes, branch + NATIVE_FRIEND_BRANCH_HEAD.length).value;
        }
      }
    }

    // Raíces: la llamada debe ir seguida de `local.set 5` y el destino tiene
    // que ser una función diminuta que consulta el Dictionary del juego.
    const valid = decorCalls.filter(call => {
      const targetBody = locateBody(bytes, codeCountInfo, importedFunctions, call.target);
      if (!targetBody || targetBody.bodyEnd - targetBody.bodyStart > 40) {
        return false;
      }
      if (indexOfPattern(
        bytes, targetBody.instructionStart, targetBody.bodyEnd, dictLookup
      ) < 0) {
        return false;
      }
      return bytes[call.offset + decorHead.length +
        ulebLength(call.target)] === 0x21;
    });
    if (valid.length === 1) {
      located.groundUpdate = valid[0].caller;
      located.decorValid = valid[0].target;
      located.decorCall = valid[0].offset;
    }
    return located;
  }

  /** Longitud en bytes que ocupa un índice codificado en ULEB128. */
  function ulebLength(value) {
    let remaining = Math.floor(value);
    let length = 1;
    while (remaining >= 128) {
      remaining = Math.floor(remaining / 128);
      length++;
    }
    return length;
  }

  function payloadLength(parts) {
    return parts.reduce((total, part) => total + part.length, 0);
  }

  function concatenate(parts) {
    const output = new Uint8Array(payloadLength(parts));
    let position = 0;
    for (const part of parts) {
      output.set(part, position);
      position += part.length;
    }
    return output;
  }

  function asByteView(source) {
    if (source instanceof ArrayBuffer) {
      return new Uint8Array(source);
    }
    if (typeof SharedArrayBuffer !== 'undefined' && source instanceof SharedArrayBuffer) {
      return new Uint8Array(source);
    }
    if (ArrayBuffer.isView(source)) {
      return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    }
    return null;
  }

  /* ══════════════ PARCHE 1 · nombres de mascotas ══════════════ */

  function matchMask(bytes, offset, mask) {
    for (let index = 0; index < mask.length; index++) {
      const expected = mask[index];
      if (expected >= 0 && bytes[offset + index] !== expected) {
        return false;
      }
    }
    return true;
  }

  /** Convierte el cuerpo de una función en `0 locales; nop…nop; end`. */
  function neutralizeBody(bytes, offset, size) {
    bytes[offset] = 0x00;
    for (let index = 1; index < size - 1; index++) {
      bytes[offset + index] = 0x01; // nop
    }
    bytes[offset + size - 1] = 0x0B; // end
  }

  /**
   * Neutraliza AddPetLabel / AddJujaLabel para que no se cree la etiqueta
   * de nombre de la mascota. Devuelve una copia del módulo ya parcheada.
   */
  function patchPetLabels(inputBytes, keys) {
    const bytes = new Uint8Array(inputBytes);
    const sections = parseSections(bytes);
    if (!sections) {
      return null;
    }
    const codeSection = findSection(sections, 10);
    if (!codeSection) {
      return null;
    }
    const countInfo = readUleb(bytes, codeSection.payloadStart);
    const applied = [];
    let position = countInfo.next;
    for (let index = 0; index < countInfo.value; index++) {
      const sizeInfo = readUleb(bytes, position);
      const bodyStart = sizeInfo.next;
      const bodyEnd = bodyStart + sizeInfo.value;
      // Prefiltro barato (locals=0, 2 locals, 1 f32… del prólogo de AddPetLabel).
      if (sizeInfo.value === PET_LABEL_BODY_SIZE &&
          bytes[bodyStart] === 0x01 && bytes[bodyStart + 1] === 0x02 &&
          bytes[bodyStart + 2] === 0x7F) {
        for (const key of keys) {
          const target = PET_TARGETS[key];
          if (target && matchMask(bytes, bodyStart, target.mask)) {
            neutralizeBody(bytes, bodyStart, sizeInfo.value);
            applied.push({ key, off: bodyStart, size: sizeInfo.value });
            break;
          }
        }
      }
      position = bodyEnd;
    }
    return applied.length ? { bytes, applied } : null;
  }

  /* ══════════════ PARCHE 2 · zoom + contorno ══════════════ */

  function exportExists(bytes, section, exportName) {
    const countInfo = readUleb(bytes, section.payloadStart);
    const decoder = new TextDecoder();
    let position = countInfo.next;
    for (let index = 0; index < countInfo.value; index++) {
      const lengthInfo = readUleb(bytes, position);
      const nameStart = lengthInfo.next;
      const nameEnd = nameStart + lengthInfo.value;
      const name = decoder.decode(bytes.subarray(nameStart, nameEnd));
      position = nameEnd + 1;
      position = readUleb(bytes, position).next;
      if (name === exportName) {
        return true;
      }
    }
    return false;
  }

  function makeExportEntry(name, kind, index) {
    const encodedName = new TextEncoder().encode(name);
    return concatenate([
      encodeUleb(encodedName.length),
      encodedName,
      new Uint8Array([kind]),
      encodeUleb(index)
    ]);
  }

  /* Localiza la estática que apunta al manager del que cuelga ArenaData
     (manager +0x5C → +0x4C). Se ancla en la cadena que HandleStartGame usa
     justo antes de guardar _teamMode (ArenaData +0xA4). Devuelve 0 si no
     aparece (en ese caso el chequeo de equipo queda como reserva). */
  function findArenaDataStatic(bytes, codeSection) {
    const CHAIN = [0x28, 0x02, 0x00, 0x28, 0x02, 0x5C, 0x28, 0x02, 0x4C];
    const TEAM_STORE = [0x3A, 0x00, 0xA4, 0x01];
    const start = codeSection.payloadStart;
    const end = codeSection.payloadEnd;
    let found = 0;
    let cursor = start;
    while (cursor < end) {
      const position = bytes.indexOf(0x28, cursor);
      if (position < 0 || position + CHAIN.length >= end) {
        break;
      }
      cursor = position + 1;
      let matches = true;
      for (let offset = 1; offset < CHAIN.length; offset++) {
        if (bytes[position + offset] !== CHAIN[offset]) {
          matches = false;
          break;
        }
      }
      if (!matches) {
        continue;
      }
      let address = 0;
      for (let back = 1; back <= 6; back++) {
        if (position - back < start) {
          break;
        }
        if (bytes[position - back] !== 0x41) {
          continue;
        }
        const decoded = readUleb(bytes, position - back + 1);
        if (decoded.next === position) {
          address = decoded.value;
          break;
        }
      }
      if (!address) {
        continue;
      }
      let hasTeamStore = false;
      const limit = Math.min(position + CHAIN.length + 48, end - TEAM_STORE.length);
      for (let scan = position + CHAIN.length; scan < limit; scan++) {
        if (bytes[scan] === TEAM_STORE[0] && bytes[scan + 1] === TEAM_STORE[1] &&
            bytes[scan + 2] === TEAM_STORE[2] && bytes[scan + 3] === TEAM_STORE[3]) {
          hasTeamStore = true;
          break;
        }
      }
      if (!hasTeamStore) {
        continue;
      }
      if (found && found !== address) {
        throw new Error('La firma de ArenaData es ambigua');
      }
      found = address;
    }
    return found;
  }

  function makeNativePatch(inputBytes) {
    const bytes = inputBytes;
    if (bytes.length < WASM_MIN_SIZE) {
      return null;
    }
    const sections = parseSections(bytes);
    if (!sections) {
      return null;
    }

    const typeSection = findSection(sections, 1);
    const importSection = findSection(sections, 2);
    const functionSection = findSection(sections, 3);
    const globalSection = findSection(sections, 6);
    const exportSection = findSection(sections, 7);
    const codeSection = findSection(sections, 10);
    if (!typeSection || !importSection || !functionSection ||
        !globalSection || !exportSection || !codeSection) {
      return null;
    }

    stats.patchAttempted = true;

    const requiredExports = [
      SCALE_EXPORT,
      CONTOUR_ENABLED_EXPORT,
      CONTOUR_OWN_EXPORT,
      CONTOUR_OTHERS_EXPORT,
      CONTOUR_FRIENDS_EXPORT,
      CONTOUR_OWN_R_EXPORT,
      CONTOUR_OWN_G_EXPORT,
      CONTOUR_OWN_B_EXPORT,
      CONTOUR_OTHERS_R_EXPORT,
      CONTOUR_OTHERS_G_EXPORT,
      CONTOUR_OTHERS_B_EXPORT,
      CONTOUR_OWN_WIDTH_EXPORT,
      CONTOUR_OTHERS_WIDTH_EXPORT
    ];
    const existingExports = requiredExports.filter(name =>
      exportExists(bytes, exportSection, name)
    );
    if (existingExports.length === requiredExports.length) {
      stats.patchBuilt = true;
      // Módulo ya parcheado (misma carga): el chequeo de equipo existe si la
      // exportación correspondiente está presente.
      stats.teamSupport = exportExists(bytes, exportSection, TEAM_CHECK_EXPORT);
      return bytes;
    }
    if (existingExports.length) {
      throw new Error('Se detectó un módulo LBS parcialmente parcheado e incompatible');
    }

    const imported = countImportedFunctionsAndGlobals(bytes, importSection);

    // Trece globals mutables: zoom, tres controles del contorno, un flag para
    // incluir amigos, componentes RGB y anchos separados para «mío+amigos» y
    // «otros». JavaScript escribe los ajustes guardados al crear la instancia.
    const globalCountInfo = readUleb(bytes, globalSection.payloadStart);
    const scaleGlobalIndex = imported.globals + globalCountInfo.value;
    const contourEnabledGlobalIndex = scaleGlobalIndex + 1;
    const contourOwnGlobalIndex = scaleGlobalIndex + 2;
    const contourOthersGlobalIndex = scaleGlobalIndex + 3;
    const contourFriendsGlobalIndex = scaleGlobalIndex + 4;
    const contourOwnRGlobalIndex = scaleGlobalIndex + 5;
    const contourOwnGGlobalIndex = scaleGlobalIndex + 6;
    const contourOwnBGlobalIndex = scaleGlobalIndex + 7;
    const contourOthersRGlobalIndex = scaleGlobalIndex + 8;
    const contourOthersGGlobalIndex = scaleGlobalIndex + 9;
    const contourOthersBGlobalIndex = scaleGlobalIndex + 10;
    const contourOwnWidthGlobalIndex = scaleGlobalIndex + 11;
    const contourOthersWidthGlobalIndex = scaleGlobalIndex + 12;
    // Puntero a la ArenaData viva (lo escribe el parche de ArenaData.AdviceTime).
    const arenaDataGlobalIndex = scaleGlobalIndex + 13;

    const f32OneGlobal = new Uint8Array([
      0x7D, 0x01, 0x43, 0x00, 0x00, 0x80, 0x3F, 0x0B
    ]);
    const mutableI32ZeroGlobal = new Uint8Array([
      0x7F, 0x01, 0x41, 0x00, 0x0B
    ]);
    const mutableI32OneGlobal = new Uint8Array([
      0x7F, 0x01, 0x41, 0x01, 0x0B
    ]);
    const mutableF32ZeroGlobal = new Uint8Array([
      0x7D, 0x01, 0x43, 0x00, 0x00, 0x00, 0x00, 0x0B
    ]);
    const globalParts = [
      encodeUleb(globalCountInfo.value + 14),
      bytes.subarray(globalCountInfo.next, globalSection.payloadEnd),
      f32OneGlobal,
      mutableI32ZeroGlobal,   // contourEnabled
      mutableI32ZeroGlobal,   // contourOwn
      mutableI32ZeroGlobal,   // contourOthers
      mutableI32OneGlobal,    // contourFriends (por defecto: sí)
      mutableF32ZeroGlobal,   // ownR
      mutableF32ZeroGlobal,   // ownG
      mutableF32ZeroGlobal,   // ownB
      mutableF32ZeroGlobal,   // othersR
      mutableF32ZeroGlobal,   // othersG
      mutableF32ZeroGlobal,   // othersB
      mutableF32ZeroGlobal,   // ownWidth
      mutableF32ZeroGlobal,   // othersWidth
      mutableI32ZeroGlobal    // arenaData (puntero a la arena viva)
    ];

    // Dos funciones nuevas al final del módulo: lbsStrEqual(a, b) y
    // lbsTeamCheck(gusano). Los índices absolutos incluyen los imports.
    const codeCountInfo = readUleb(bytes, codeSection.payloadStart);
    const codeCount = codeCountInfo.value;
    const strEqualsIndex = imported.functions + codeCount;
    const teamCheckIndex = strEqualsIndex + 1;
    const teamReasonIndex = teamCheckIndex + 1;
    const decorAllowedIndex = teamReasonIndex + 1;
    const arenaDataStatic = findArenaDataStatic(bytes, codeSection);

    // Índices reales de este build, buscados por firma (no fijados a mano).
    const located = locateNativeFunctions(
      bytes, codeCountInfo, imported.functions, Boolean(settings.hideWaterRoots)
    );
    stats.indices = {
      camera: located.camera,
      shadow: located.shadow,
      checkUnitFlag: located.checkUnitFlag,
      groundUpdate: located.groundUpdate,
      decorValid: located.decorValid
    };
    if (located.camera < 0 || located.shadow < 0) {
      console.warn(
        '[LBS Vision] Firmas nativas: cámara ' +
        (located.camera < 0 ? `no encontrada (${located.cameraHits} candidatas)` : located.camera) +
        ' · contorno ' +
        (located.shadow < 0 ? `no encontrado (${located.shadowHits} candidatas)` : located.shadow)
      );
    }

    // Filtro de raíces del agua: se lee el índice del diccionario del propio
    // bytecode del juego (Dictionary.ContainsKey) para reutilizarlo.
    const wantRoots = Boolean(settings.hideWaterRoots);
    let dictionaryIndex = -1;
    if (wantRoots && located.decorValid >= 0) {
      const validBody = locateBody(
        bytes, codeCountInfo, imported.functions, located.decorValid
      );
      if (validBody) {
        dictionaryIndex = readDictionaryIndex(bytes, validBody);
      }
    }
    const teamHelpers = arenaDataStatic
      ? buildTeamHelpers(
        arenaDataStatic,
        strEqualsIndex,
        arenaDataGlobalIndex,
        dictionaryIndex >= 0 ? { dictionaryIndex } : undefined
      )
      : buildTeamHelperStubs();
    stats.teamSupport = Boolean(arenaDataStatic);
    stats.teamStatic = arenaDataStatic;
    if (arenaDataStatic) {
      console.info(
        `[LBS Vision] Compañeros de equipo activados ` +
        `(ArenaData en 0x${arenaDataStatic.toString(16)}).`
      );
    } else {
      console.warn(
        '[LBS Vision] No se encontró la firma de ArenaData: ' +
        'el contorno de compañeros de equipo queda desactivado.'
      );
    }

    // ── raíces del agua: ¿se puede aplicar el filtro? ──────────────────
    const decorCallHead = new Uint8Array([0x20, 0x05, 0x20, 0x02, 0x41, 0x00, 0x10]);
    const decorCallTail = new Uint8Array([0x21, 0x05]);
    const decorTypeIndex = located.decorValid >= 0
      ? findFunctionTypeIndex(bytes, functionSection, imported.functions, located.decorValid)
      : -1;
    const rootsActive = wantRoots && dictionaryIndex >= 0 && decorTypeIndex >= 0 &&
      located.groundUpdate >= 0 && located.decorCall >= 0;
    stats.rootsFilter = rootsActive;
    if (wantRoots && !rootsActive) {
      stats.rootsSkipped = 'firma de ArenaGroundController.Update no encontrada';
      console.warn('[LBS Vision] No se pudo filtrar las raíces del agua en este build');
    }

    const typeCountInfo = readUleb(bytes, typeSection.payloadStart);
    const strEqualsTypeIndex = typeCountInfo.value;
    const teamCheckTypeIndex = typeCountInfo.value + 1;
    const typeParts = [
      encodeUleb(typeCountInfo.value + 2),
      bytes.subarray(typeCountInfo.next, typeSection.payloadEnd),
      new Uint8Array([0x60, 0x02, 0x7F, 0x7F, 0x01, 0x7F]), // (i32, i32) -> i32
      new Uint8Array([0x60, 0x01, 0x7F, 0x01, 0x7F])        // (i32) -> i32
    ];
    const functionCountInfo = readUleb(bytes, functionSection.payloadStart);
    const functionParts = [
      encodeUleb(functionCountInfo.value + 3 + (rootsActive ? 1 : 0)),
      bytes.subarray(functionCountInfo.next, functionSection.payloadEnd),
      encodeUleb(strEqualsTypeIndex),
      encodeUleb(teamCheckTypeIndex),
      encodeUleb(teamCheckTypeIndex)
    ];
    if (rootsActive) {
      functionParts.push(encodeUleb(decorTypeIndex));
    }

    const exportCountInfo = readUleb(bytes, exportSection.payloadStart);
    const exportParts = [
      encodeUleb(exportCountInfo.value + 16 + (rootsActive ? 1 : 0)),
      bytes.subarray(exportCountInfo.next, exportSection.payloadEnd),
      makeExportEntry(SCALE_EXPORT, 0x03, scaleGlobalIndex),
      makeExportEntry(CONTOUR_ENABLED_EXPORT, 0x03, contourEnabledGlobalIndex),
      makeExportEntry(CONTOUR_OWN_EXPORT, 0x03, contourOwnGlobalIndex),
      makeExportEntry(CONTOUR_OTHERS_EXPORT, 0x03, contourOthersGlobalIndex),
      makeExportEntry(CONTOUR_FRIENDS_EXPORT, 0x03, contourFriendsGlobalIndex),
      makeExportEntry(CONTOUR_OWN_R_EXPORT, 0x03, contourOwnRGlobalIndex),
      makeExportEntry(CONTOUR_OWN_G_EXPORT, 0x03, contourOwnGGlobalIndex),
      makeExportEntry(CONTOUR_OWN_B_EXPORT, 0x03, contourOwnBGlobalIndex),
      makeExportEntry(CONTOUR_OTHERS_R_EXPORT, 0x03, contourOthersRGlobalIndex),
      makeExportEntry(CONTOUR_OTHERS_G_EXPORT, 0x03, contourOthersGGlobalIndex),
      makeExportEntry(CONTOUR_OTHERS_B_EXPORT, 0x03, contourOthersBGlobalIndex),
      makeExportEntry(CONTOUR_OWN_WIDTH_EXPORT, 0x03, contourOwnWidthGlobalIndex),
      makeExportEntry(CONTOUR_OTHERS_WIDTH_EXPORT, 0x03, contourOthersWidthGlobalIndex),
      makeExportEntry(TEAM_CHECK_EXPORT, 0x00, teamCheckIndex),
      makeExportEntry(TEAM_REASON_EXPORT, 0x00, teamReasonIndex),
      makeExportEntry(ARENA_DATA_EXPORT, 0x03, arenaDataGlobalIndex),
      ...(rootsActive ? [makeExportEntry(DECOR_ALLOWED_EXPORT, 0x00, decorAllowedIndex)] : [])
    ];

    const wantedFunctions = new Set([located.camera, located.shadow]);
    if (rootsActive) {
      wantedFunctions.add(located.groundUpdate);
    }
    const bodies = new Map();
    let position = codeCountInfo.next;
    for (let bodyIndex = 0; bodyIndex < codeCountInfo.value; bodyIndex++) {
      const bodySizePosition = position;
      const sizeInfo = readUleb(bytes, position);
      const bodyStart = sizeInfo.next;
      const bodyEnd = bodyStart + sizeInfo.value;
      if (bodyEnd > codeSection.payloadEnd) {
        throw new Error('Cuerpo de función WebAssembly truncado');
      }
      const functionIndex = imported.functions + bodyIndex;
      if (wantedFunctions.has(functionIndex)) {
        bodies.set(functionIndex, {
          bodySizePosition,
          bodyStart,
          bodyEnd,
          instructionStart: getInstructionStart(bytes, bodyStart)
        });
      }
      position = bodyEnd;
    }
    if (bodies.size !== wantedFunctions.size) {
      throw new Error('No se encontraron las funciones nativas esperadas');
    }

    // ── Zoom: ArenaCameraController.AdviceTime ──────────────────────────
    const cameraBody = bodies.get(located.camera);
    const signaturePosition = findPattern(
      bytes,
      cameraBody.bodyStart,
      cameraBody.bodyEnd,
      ADVICE_TIME_SIGNATURE
    );
    if (signaturePosition < 0) {
      throw new Error('La firma de ArenaCameraController.AdviceTime no coincide');
    }
    const scaleInstruction = concatenate([
      new Uint8Array([0x23]), encodeUleb(scaleGlobalIndex), new Uint8Array([0x94])
    ]);
    cameraBody.parts = [
      bytes.subarray(cameraBody.bodyStart, signaturePosition + 2),
      scaleInstruction,
      bytes.subarray(signaturePosition + 2, cameraBody.bodyEnd)
    ];

    // ── Contorno: ArenaSnakeRenderer.UpdateShadowColor ──────────────────
    // SnakeData.IsPlayer() es exactamente `(flags_at_0x1c & 1)` en este build.
    const makeIsPlayerExpression = () => new Uint8Array([
      0x20, 0x00,       // local.get this
      0x28, 0x02, 0x40, // i32.load _snakeData (0x40)
      0x28, 0x02, 0x1C, // i32.load _unitFlags (0x1c)
      0x41, 0x01, 0x71  // i32.const 1; i32.and
    ]);

    // SnakeData.IsFriend() es `(_unitFlags & 2) != 0` en este build.
    // Se suma el modo de arena «solo amigos» que el renderer ya guarda
    // en _isAllFriends (0x84) y que el propio juego pinta como amigos.
    // Por último se consulta nuestra propia función wasm, que reconoce a los
    // compañeros de equipo y a los aliados (mismo grupo o misma party).
    const makeTeamMateExpression = () => new Uint8Array([
      0x20, 0x00,                   // local.get this
      0x28, 0x02, 0x40,             // i32.load _snakeData (0x40)
      0x10, ...encodeUleb(teamCheckIndex) // call lbsTeamCheck(gusano)
    ]);
    const makeIsFriendExpression = () => concatenate([
      new Uint8Array([
        0x20, 0x00,                   // local.get this
        0x28, 0x02, 0x40,             // i32.load _snakeData (0x40)
        0x2D, 0x00, 0x1C,             // i32.load8_u _unitFlags (0x1c)
        0x41, 0x02, 0x71,             // i32.const 2; i32.and
        0x20, 0x00,                   // local.get this
        0x2D, 0x00, 0x84, 0x01,       // i32.load8_u _isAllFriends (0x84)
        0x72,                         // i32.or
        0x20, 0x00,                   // local.get this
        0x28, 0x02, 0x40,             // i32.load _snakeData (0x40)
        0x2D, 0x00, 0xBC, 0x01,       // i32.load8_u hasAlliaes (0xBC)
        0x72                          // i32.or
      ]),
      makeTeamMateExpression(),
      new Uint8Array([0x72])          // i32.or con el chequeo de equipo
    ]);

    // «mi gusano» = IsPlayer() || (incluirAmigos && IsFriend())
    const makeOwnGroupExpression = () => concatenate([
      makeIsPlayerExpression(),
      new Uint8Array([0x23]), encodeUleb(contourFriendsGlobalIndex),
      makeIsFriendExpression(),
      new Uint8Array([0x71]), // i32.and con el flag de amigos
      new Uint8Array([0x72])  // i32.or con IsPlayer
    ]);

    // true cuando el contorno añadido aplica a este renderer:
    // habilitado && ((mío && esMíoOAmigo) || (otros && !esMíoOAmigo))
    const makeContourCategoryExpression = () => concatenate([
      new Uint8Array([0x23]), encodeUleb(contourEnabledGlobalIndex),
      new Uint8Array([0x23]), encodeUleb(contourOwnGlobalIndex),
      makeOwnGroupExpression(),
      new Uint8Array([0x71]), // i32.and con contourOwn
      new Uint8Array([0x23]), encodeUleb(contourOthersGlobalIndex),
      makeOwnGroupExpression(),
      new Uint8Array([
        0x45, // i32.eqz
        0x71, // i32.and con contourOthers
        0x72, // i32.or mío/otros
        0x71  // i32.and con contourEnabled
      ])
    ]);

    // Se conserva la selección nativa del modo espectador y se añaden las
    // categorías elegidas. Cuando aplica nuestro contorno se suprime solo la
    // rama de color de amigos que competiría con él.
    const selectedReplacement = concatenate([
      NATIVE_SELECTED_READ,
      makeContourCategoryExpression(),
      new Uint8Array([0x72]) // i32.or
    ]);
    const allFriendsReplacement = concatenate([
      NATIVE_ALL_FRIENDS_READ,
      makeContourCategoryExpression(),
      new Uint8Array([0x45, 0x71]) // i32.eqz; i32.and
    ]);

    // Elige el componente RGB guardado según sea «mío+amigos» u «otros», pero
    // mantiene el componente verde original cuando no aplica nuestro contorno.
    const makeColorComponent = (
      ownGlobalIndex,
      othersGlobalIndex,
      nativeF32Instruction,
      targetLocalIndex
    ) => concatenate([
      new Uint8Array([0x23]), encodeUleb(ownGlobalIndex),
      new Uint8Array([0x23]), encodeUleb(othersGlobalIndex),
      makeOwnGroupExpression(),
      new Uint8Array([0x1B]), // select mío : otros
      nativeF32Instruction,
      makeContourCategoryExpression(),
      new Uint8Array([0x1B, 0x21, targetLocalIndex])
    ]);
    const selectedStyleReplacement = concatenate([
      // El código original guarda G en el local 5, B en el 3 y R en el 6.
      makeColorComponent(
        contourOwnGGlobalIndex, contourOthersGGlobalIndex,
        new Uint8Array([0x43, 0x9A, 0x99, 0x59, 0x3F]), 0x05
      ),
      makeColorComponent(
        contourOwnBGlobalIndex, contourOthersBGlobalIndex,
        new Uint8Array([0x43, 0xCD, 0xCC, 0xCC, 0x3D]), 0x03
      ),
      makeColorComponent(
        contourOwnRGlobalIndex, contourOthersRGlobalIndex,
        new Uint8Array([0x43, 0xCD, 0xCC, 0xCC, 0x3D]), 0x06
      ),
      // Cuarto componente: ancho nativo del contorno exterior.
      new Uint8Array([0x23]), encodeUleb(contourOwnWidthGlobalIndex),
      new Uint8Array([0x23]), encodeUleb(contourOthersWidthGlobalIndex),
      makeOwnGroupExpression(),
      new Uint8Array([0x1B]),
      new Uint8Array([0x43, 0x00, 0x00, 0x00, 0x40]), // 2.0 nativo
      makeContourCategoryExpression(),
      new Uint8Array([0x1B])
    ]);

    // ── ArenaData viva ─────────────────────────────────────────────────
    // El puntero lo mantiene el propio script desde JavaScript (escribe el
    // global exportado) leyendo la cadena estática de ArenaData. Así no hace
    // falta engancharse a ninguna función interna, que es lo que se rompía
    // con cada actualización del cliente.

    // ── Los aliados se desvían antes de llegar a nuestro parche ─────────
    // El renderer nativo manda a los amigos y a los gusanos con hasAlliaes a
    // su rama de color de amigos (87-183) con un `br_if` temprano. Con
    // nuestro contorno activo anulamos ese desvío para que sigan el flujo
    // normal y caigan en la comprobación de selección ya parcheada, donde
    // `(flags & 2)` y el chequeo de equipo los marcan como «míos».
    const checkUnitFlagIndex = located.checkUnitFlag >= 0
      ? located.checkUnitFlag
      : CHECK_UNIT_FLAG_INDEX;
    const friendBranchTail = concatenate([
      NATIVE_FRIEND_BRANCH_HEAD,
      encodeUleb(checkUnitFlagIndex)
    ]);
    const friendBranch = concatenate([
      friendBranchTail,
      new Uint8Array([0x0D, 0x00])
    ]);
    const alliesBranch = NATIVE_ALLIES_BRANCH;
    const gateOff = concatenate([
      new Uint8Array([0x23]), encodeUleb(contourEnabledGlobalIndex),
      new Uint8Array([0x23]), encodeUleb(contourOwnGlobalIndex),
      new Uint8Array([0x23]), encodeUleb(contourOthersGlobalIndex),
      new Uint8Array([
        0x72, // i32.or (own || others)
        0x71, // i32.and con contourEnabled
        0x45, // i32.eqz  → 1 cuando NUESTRO contorno no aplica
        0x71  // i32.and con la condición nativa
      ])
    ]);
    const gatedFriendBranch = concatenate([
      friendBranchTail,
      gateOff,
      new Uint8Array([0x0D, 0x00])
    ]);
    const gatedAlliesBranch = concatenate([
      alliesBranch.subarray(0, alliesBranch.length - 2),
      gateOff,
      new Uint8Array([0x0D, 0x00])
    ]);

    const shadowBody = bodies.get(located.shadow);
    const alliesPositions = findAllPatterns(
      bytes, shadowBody.instructionStart, shadowBody.bodyEnd, alliesBranch
    );
    const friendPositions = findAllPatterns(
      bytes, shadowBody.instructionStart, shadowBody.bodyEnd, friendBranch
    );
    if (alliesPositions.length !== 1 || friendPositions.length !== 1) {
      throw new Error('Las ramas nativas de aliados no coinciden');
    }
    const selectedPositions = findAllPatterns(
      bytes, shadowBody.instructionStart, shadowBody.bodyEnd, NATIVE_SELECTED_READ
    );
    const allFriendsPositions = findAllPatterns(
      bytes, shadowBody.instructionStart, shadowBody.bodyEnd, NATIVE_ALL_FRIENDS_READ
    );
    const selectedStylePositions = findAllPatterns(
      bytes, shadowBody.instructionStart, shadowBody.bodyEnd, NATIVE_SELECTED_STYLE
    );
    if (selectedPositions.length !== 2 ||
        allFriendsPositions.length !== 3 ||
        selectedStylePositions.length !== 1) {
      throw new Error('La firma de ArenaSnakeRenderer.UpdateShadowColor no coincide');
    }

    const shadowReplacements = [
      ...alliesPositions.map(start => ({
        start, end: start + alliesBranch.length, bytes: gatedAlliesBranch
      })),
      ...friendPositions.map(start => ({
        start, end: start + friendBranch.length, bytes: gatedFriendBranch
      })),
      ...selectedPositions.map(start => ({
        start, end: start + NATIVE_SELECTED_READ.length, bytes: selectedReplacement
      })),
      ...allFriendsPositions.map(start => ({
        start, end: start + NATIVE_ALL_FRIENDS_READ.length, bytes: allFriendsReplacement
      })),
      ...selectedStylePositions.map(start => ({
        start, end: start + NATIVE_SELECTED_STYLE.length, bytes: selectedStyleReplacement
      }))
    ].sort((left, right) => left.start - right.start);

    shadowBody.parts = [];
    let shadowCursor = shadowBody.bodyStart;
    for (const replacement of shadowReplacements) {
      if (replacement.start < shadowCursor) {
        throw new Error('Las firmas del contorno nativo se superponen');
      }
      shadowBody.parts.push(
        bytes.subarray(shadowCursor, replacement.start),
        replacement.bytes
      );
      shadowCursor = replacement.end;
    }
    shadowBody.parts.push(bytes.subarray(shadowCursor, shadowBody.bodyEnd));

    // ── Raíces del agua: el filtro se consulta antes de instanciar ──────
    // El decorado sólo se crea si IsValidDecorationType(tipo) devuelve true;
    // redirigimos esa llamada a nuestra función, que rechaza las raíces.
    if (rootsActive) {
      const ground = bodies.get(located.groundUpdate);
      const callPosition = located.decorCall;
      const replacement = concatenate([
        decorCallHead,
        encodeUleb(decorAllowedIndex),
        decorCallTail
      ]);
      const end = callPosition + decorCallHead.length +
        ulebLength(located.decorValid) + decorCallTail.length;
      ground.parts = [
        bytes.subarray(ground.bodyStart, callPosition),
        replacement,
        bytes.subarray(end, ground.bodyEnd)
      ];
      console.info(
        `[LBS Vision] Raíces del agua desactivadas ` +
        `(decorados 4 y 5, función ${decorAllowedIndex}).`
      );
    }

    // ── Reconstrucción del módulo ───────────────────────────────────────
    const sortedBodies = [...bodies.values()].sort(
      (left, right) => left.bodySizePosition - right.bodySizePosition
    );
    const codeParts = [encodeUleb(codeCount + 3 + (rootsActive ? 1 : 0))];
    let codeCursor = codeCountInfo.next;
    for (const body of sortedBodies) {
      codeParts.push(bytes.subarray(codeCursor, body.bodySizePosition));
      codeParts.push(encodeUleb(payloadLength(body.parts)), ...body.parts);
      codeCursor = body.bodyEnd;
    }
    codeParts.push(bytes.subarray(codeCursor, codeSection.payloadEnd));
    codeParts.push(
      encodeUleb(teamHelpers.strEqualsBody.length),
      teamHelpers.strEqualsBody,
      encodeUleb(teamHelpers.teamCheckBody.length),
      teamHelpers.teamCheckBody,
      encodeUleb(teamHelpers.teamReasonBody.length),
      teamHelpers.teamReasonBody
    );
    if (rootsActive) {
      codeParts.push(
        encodeUleb(teamHelpers.decorAllowedBody.length),
        teamHelpers.decorAllowedBody
      );
    }

    const replacements = new Map([
      [typeSection, typeParts],
      [functionSection, functionParts],
      [globalSection, globalParts],
      [exportSection, exportParts],
      [codeSection, codeParts]
    ]);
    const moduleParts = [bytes.subarray(0, 8)];
    for (const section of sections) {
      const sectionParts = replacements.get(section) || [
        bytes.subarray(section.payloadStart, section.payloadEnd)
      ];
      moduleParts.push(new Uint8Array([section.id]));
      moduleParts.push(encodeUleb(payloadLength(sectionParts)));
      moduleParts.push(...sectionParts);
    }

    const patched = concatenate(moduleParts);
    stats.patchBuilt = true;
    console.info(
      `[LBS Vision] Zoom y contorno nativos parcheados ` +
      `(${bytes.length} → ${patched.length} bytes).`
    );
    return patched;
  }

  /* ══════════════ construcción del módulo final ══════════════ */

  function activePetKeys() {
    const keys = [];
    if (settings.hidePetNames) {
      keys.push('pets');
    }
    if (settings.hideJujaNames) {
      keys.push('jujas');
    }
    return keys;
  }

  /** Aplica, en orden: nombres de mascotas → zoom/contorno. */
  function buildPatchedModule(inputBytes) {
    let bytes = inputBytes;
    const petApplied = [];

    const petKeys = activePetKeys();
    if (petKeys.length) {
      const petResult = patchPetLabels(bytes, petKeys);
      if (petResult) {
        bytes = petResult.bytes;
        petApplied.push(...petResult.applied);
      } else {
        stats.petSkipped = 'firma no encontrada';
      }
    }

    let contourBuilt = false;
    try {
      const contour = makeNativePatch(bytes);
      if (contour) {
        bytes = contour;
        contourBuilt = true;
      }
    } catch (error) {
      markPatchFailure(error);
    }

    stats.petsPatched = petApplied.length > 0;
    stats.petTargets = petApplied;
    return { bytes, petApplied, contourBuilt };
  }

  function patchCandidate(bytes) {
    try {
      return buildPatchedModule(bytes).bytes;
    } catch (error) {
      markPatchFailure(error);
      return bytes;
    }
  }

  function markPatchFailure(error) {
    stats.patchBuilt = false;
    stats.patchError = error?.message || String(error);
    console.error('[LBS Vision] No se pudo aplicar el parche nativo:', error);
    updateMenu();
  }

  /* ══════════════ aplicación de ajustes al juego ══════════════ */

  function applyScaleToGame() {
    if (!visionScaleGlobal) {
      return;
    }
    try {
      visionScaleGlobal.value = settings.viewPercent / 100;
      stats.scaleReady = true;
      stats.zoomError = '';
    } catch (error) {
      stats.scaleReady = false;
      stats.zoomError = String(error?.message || error);
    }
  }

  function applyContourToGame() {
    if (!contourEnabledGlobal || !contourOwnGlobal || !contourOthersGlobal ||
        !contourFriendsGlobal ||
        !Object.values(contourColorGlobals).every(Boolean) ||
        !Object.values(contourWidthGlobals).every(Boolean)) {
      return;
    }
    try {
      const [ownR, ownG, ownB] = hexToRgbUnit(settings.contourOwnColor);
      const [othersR, othersG, othersB] = hexToRgbUnit(settings.contourOthersColor);
      contourEnabledGlobal.value = settings.contourEnabled ? 1 : 0;
      contourOwnGlobal.value = settings.contourOwn ? 1 : 0;
      contourOthersGlobal.value = settings.contourOthers ? 1 : 0;
      contourFriendsGlobal.value = settings.contourFriends ? 1 : 0;
      contourColorGlobals.ownR.value = ownR;
      contourColorGlobals.ownG.value = ownG;
      contourColorGlobals.ownB.value = ownB;
      contourColorGlobals.othersR.value = othersR;
      contourColorGlobals.othersG.value = othersG;
      contourColorGlobals.othersB.value = othersB;
      contourWidthGlobals.own.value = clamp(
        toNumber(settings.contourOwnWidth, DEFAULT_CONTOUR_WIDTH),
        MIN_CONTOUR_WIDTH,
        MAX_CONTOUR_WIDTH
      );
      contourWidthGlobals.others.value = clamp(
        toNumber(settings.contourOthersWidth, DEFAULT_CONTOUR_WIDTH),
        MIN_CONTOUR_WIDTH,
        MAX_CONTOUR_WIDTH
      );
      stats.contourReady = true;
      stats.contourError = '';
    } catch (error) {
      stats.contourReady = false;
      stats.contourError = String(error?.message || error);
    }
  }

  function captureInstance(result) {
    const instance = result instanceof WebAssembly.Instance ? result : result?.instance;
    if (!instance) {
      return result;
    }
    stats.instanceCaptured = true;
    gameInstance = instance;
    const exports = instance.exports || {};
    const scale = exports[SCALE_EXPORT];
    const contourEnabled = exports[CONTOUR_ENABLED_EXPORT];
    const contourOwn = exports[CONTOUR_OWN_EXPORT];
    const contourOthers = exports[CONTOUR_OTHERS_EXPORT];
    const contourFriends = exports[CONTOUR_FRIENDS_EXPORT];
    const colors = {
      ownR: exports[CONTOUR_OWN_R_EXPORT],
      ownG: exports[CONTOUR_OWN_G_EXPORT],
      ownB: exports[CONTOUR_OWN_B_EXPORT],
      othersR: exports[CONTOUR_OTHERS_R_EXPORT],
      othersG: exports[CONTOUR_OTHERS_G_EXPORT],
      othersB: exports[CONTOUR_OTHERS_B_EXPORT]
    };
    const widths = {
      own: exports[CONTOUR_OWN_WIDTH_EXPORT],
      others: exports[CONTOUR_OTHERS_WIDTH_EXPORT]
    };

    if (scale instanceof WebAssembly.Global) {
      visionScaleGlobal = scale;
      applyScaleToGame();
    }
    if (contourEnabled instanceof WebAssembly.Global &&
        contourOwn instanceof WebAssembly.Global &&
        contourOthers instanceof WebAssembly.Global &&
        contourFriends instanceof WebAssembly.Global &&
        Object.values(colors).every(value => value instanceof WebAssembly.Global) &&
        Object.values(widths).every(value => value instanceof WebAssembly.Global)) {
      contourEnabledGlobal = contourEnabled;
      contourOwnGlobal = contourOwn;
      contourOthersGlobal = contourOthers;
      contourFriendsGlobal = contourFriends;
      Object.assign(contourColorGlobals, colors);
      Object.assign(contourWidthGlobals, widths);
      applyContourToGame();
    }
    if (stats.scaleReady || stats.contourReady) {
      console.info(`[LBS Vision] Funciones nativas conectadas (${VERSION}).`);
      updateMenu();
    }
    return result;
  }

  /* ══════════════ hooks de WebAssembly ══════════════ */

  function installWasmHooks() {
    if (WebAssembly.instantiate?.[HOOK_MARK]) {
      return;
    }
    const nativeInstantiate = WebAssembly.instantiate.bind(WebAssembly);
    const nativeStreaming = typeof WebAssembly.instantiateStreaming === 'function'
      ? WebAssembly.instantiateStreaming.bind(WebAssembly)
      : null;

    async function instantiateBytes(source, imports) {
      const originalBytes = asByteView(source);
      if (!originalBytes) {
        return captureInstance(await nativeInstantiate(source, imports));
      }
      const patchedBytes = patchCandidate(originalBytes);
      try {
        return captureInstance(await nativeInstantiate(patchedBytes, imports));
      } catch (error) {
        if (patchedBytes !== originalBytes) {
          markPatchFailure(error);
          console.warn('[LBS Vision] Unity continuará sin los parches.');
          return captureInstance(await nativeInstantiate(originalBytes, imports));
        }
        throw error;
      }
    }

    async function hookedInstantiate(source, imports) {
      return instantiateBytes(source, imports);
    }
    hookedInstantiate[HOOK_MARK] = true;
    WebAssembly.instantiate = hookedInstantiate;

    if (nativeStreaming) {
      async function hookedStreaming(source, imports) {
        const response = await Promise.resolve(source);
        let backup = null;
        try {
          backup = response.clone();
        } catch {
          // Solo hace falta si falla arrayBuffer().
        }
        try {
          return await instantiateBytes(await response.arrayBuffer(), imports);
        } catch (error) {
          if (backup) {
            return captureInstance(await nativeStreaming(Promise.resolve(backup), imports));
          }
          throw error;
        }
      }
      hookedStreaming[HOOK_MARK] = true;
      WebAssembly.instantiateStreaming = hookedStreaming;
    }

    stats.hooksInstalled = true;
    console.info(`[LBS Vision] Interceptor WebAssembly instalado (${VERSION}).`);
  }


  /* ══════════════ diagnóstico · estado de la arena ══════════════ */

  /* Lee el estado real del juego desde la memoria del WebAssembly para poder
     comprobar, en partida, quién aparece como aliado. Solo lectura. */
  function readPointer(view, address) {
    try {
      return view.getUint32(address, true) >>> 0;
    } catch {
      return 0;
    }
  }

  function readByte(view, address) {
    try {
      return view.getUint8(address);
    } catch {
      return null;
    }
  }

  function readUtf16String(view, address) {
    if (!address) {
      return '';
    }
    const length = readPointer(view, address + 8);
    if (length >= 0 && length <= 80) {
      let text = '';
      try {
        for (let index = 0; index < length; index++) {
          text += String.fromCharCode(view.getUint16(address + 12 + index * 2, true));
        }
      } catch {
        return '<fuera de rango>';
      }
      if (isPrintable(text)) {
        return text;
      }
    }
    // Respaldo: hay objetos de texto cuyo largo no está en +8. Se leen hasta
    // 40 caracteres UTF-16 y se corta en el primero nulo; sólo se acepta si
    // el resultado es texto imprimible (así no se muestran bytes basura).
    let raw = '';
    try {
      for (let index = 0; index < 40; index++) {
        const code = view.getUint16(address + 12 + index * 2, true);
        if (code === 0) {
          break;
        }
        raw += String.fromCharCode(code);
      }
    } catch {
      return `<largo ${length}>`;
    }
    if (raw && isPrintable(raw) && isPlausibleName(raw)) {
      return raw;
    }
    return `<largo ${length}>`;
  }

  // Un nombre rescatado sin longitud fiable se acepta solo si parece latino:
  // la basura de memoria suele mezclar CJK con ASCII.
  function isPlausibleName(text) {
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      const latin = code >= 0x20 && code <= 0x7E;
      const extended = code >= 0xA0 && code <= 0x24F;
      const emoji = code >= 0x1F000;
      if (!latin && !extended && !emoji && code !== 0xD83D && code !== 0xD83C) {
        return false;
      }
    }
    return true;
  }

  function isPrintable(text) {
    if (!text) {
      return false;
    }
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      if (code >= 0xD800 && code <= 0xDBFF) {
        // emoji u otro carácter fuera del plano básico: debe ir emparejado
        const next = text.charCodeAt(index + 1);
        if (!(next >= 0xDC00 && next <= 0xDFFF)) {
          return false;
        }
        index++;
        continue;
      }
      if (code >= 0xDC00 && code <= 0xDFFF) {
        return false;
      }
      if (code < 0x20 || code === 0x7F) {
        return false;
      }
    }
    return true;
  }

  function readPointerList(view, list) {
    if (!list) {
      return [];
    }
    const count = readPointer(view, list + 12);
    const items = readPointer(view, list + 8);
    if (!items || !(count >= 0 && count <= 400)) {
      return [];
    }
    const output = [];
    for (let index = 0; index < count; index++) {
      output.push(readPointer(view, items + 16 + index * 4));
    }
    return output;
  }

  function readStringArray(view, array) {
    if (!array) {
      return [];
    }
    const count = readPointer(view, array + 12);
    if (!(count >= 0 && count <= 400)) {
      return [];
    }
    const output = [];
    for (let index = 0; index < count; index++) {
      output.push(readUtf16String(view, readPointer(view, array + 16 + index * 4)));
    }
    return output;
  }

  function readIdArray(view, array) {
    if (!array) {
      return [];
    }
    const count = readPointer(view, array + 12);
    if (!(count >= 0 && count <= 400)) {
      return [];
    }
    const output = [];
    for (let index = 0; index < count; index++) {
      try {
        output.push(view.getUint16(array + 16 + index * 2, true));
      } catch {
        break;
      }
    }
    return output;
  }

  function arenaDataPointer(view) {
    // Primero el global que el parche mantiene al día en cada fotograma.
    const live = gameInstance?.exports?.[ARENA_DATA_EXPORT];
    if (live && typeof live.value === 'number' && live.value > 0) {
      return live.value >>> 0;
    }
    if (!stats.teamStatic) {
      return 0;
    }
    const manager = readPointer(view, stats.teamStatic);
    if (!manager) {
      return 0;
    }
    const arena = readPointer(view, manager + 0x5C);
    return arena ? readPointer(view, arena + 0x4C) : 0;
  }

  let summaryCache = { at: 0, text: '' };

  /* Resumen rápido para el menú: cuántos nombres de grupo, cuántos ids de
     party y a cuántos gusanos reconoce el chequeo de equipo. */
  function arenaSummary(memoryOverride, arenaOverride) {
    const memory = memoryOverride || gameInstance?.exports?.memory;
    if (!memory) {
      return null;
    }
    const view = new DataView(memory.buffer);
    const arena = arenaOverride || arenaDataPointer(view);
    if (!arena) {
      return { arena: 0, groupCount: 0, partyCount: 0, total: 0, allies: 0 };
    }
    const group = readPointer(view, arena + 0x14);
    const names = group ? readPointer(view, group + 0x1C) : 0;
    const groupCount = names ? Math.min(readPointer(view, names + 12), 400) : 0;
    const hunt = readPointer(view, arena + 0x64);
    const partyIds = hunt ? readPointer(view, hunt + 0x1C) : 0;
    const partyCount = partyIds ? Math.min(readPointer(view, partyIds + 12), 400) : 0;
    const snakesData = readPointer(view, arena + 0x6C);
    const list = snakesData ? readPointer(view, snakesData + 0xC) : 0;
    const total = list ? Math.min(readPointer(view, list + 12), 400) : 0;
    const teamCheck = gameInstance?.exports?.[TEAM_CHECK_EXPORT];
    let allies = 0;
    if (typeof teamCheck === 'function' && list) {
      for (const pointer of readPointerList(view, list).slice(0, 120)) {
        if (!pointer) {
          continue;
        }
        try {
          if (teamCheck(pointer)) {
            allies++;
          }
        } catch {
          // puntero reciclado: se ignora
        }
      }
    }
    return { arena, groupCount, partyCount, total, allies };
  }

  function summaryText() {
    const now = Date.now();
    if (now - summaryCache.at < 1000) {
      return summaryCache.text;
    }
    summaryCache.at = now;
    const summary = arenaSummary();
    let text = '';
    if (summary && summary.arena) {
      text = `Arena ✓ · grupo ${summary.groupCount} · party ${summary.partyCount} · ` +
        `aliados ${summary.allies}/${summary.total}`;
    } else if (summary) {
      text = 'Arena: esperando una partida';
    }
    summaryCache.text = text;
    return text;
  }

  /* Instantánea de la arena con TODAS las señales que pueden marcar a un
     gusano como compañero. Se usa para el panel de diagnóstico en pantalla. */
  function snapshotArena(memoryOverride, arenaOverride) {
    const memory = memoryOverride || gameInstance?.exports?.memory;
    if (!memory) {
      return null;
    }
    const view = new DataView(memory.buffer);
    const arena = arenaOverride || arenaDataPointer(view);
    if (!arena) {
      return null;
    }
    const group = readPointer(view, arena + 0x14);
    const groupNames = group
      ? readPointerList(view, readPointer(view, group + 0x1C))
        .map(pointer => readUtf16String(view, pointer))
      : [];
    const hunt = readPointer(view, arena + 0x64);
    const partyIds = hunt ? readIdArray(view, readPointer(view, hunt + 0x1C)) : [];
    const partyNames = hunt ? readStringArray(view, readPointer(view, hunt + 0x20)) : [];

    const snakesData = readPointer(view, arena + 0x6C);
    const playerSnake = snakesData ? readPointer(view, snakesData + 0x14) : 0;
    let myId = -1;
    if (playerSnake) {
      try {
        myId = view.getUint16(playerSnake + 0xC, true);
      } catch {
        myId = -1;
      }
    }

    const miniMap = readPointer(view, arena + 0x44);
    const miniBuffer = miniMap ? readPointer(view, miniMap + 0x14) : 0;
    const miniLength = miniBuffer ? readPointer(view, miniBuffer + 0xC) : 0;
    const colorOf = id => {
      if (!miniBuffer || !(id >= 0 && id < Math.min(miniLength, 4096))) {
        return null;
      }
      try {
        return view.getUint32(miniBuffer + 16 + id * 4, true);
      } catch {
        return null;
      }
    };
    const myColor = colorOf(myId);

    const top = readPointer(view, arena + 0x4C);
    const rows = top ? readPointer(view, top + 0x1C) : 0;
    const rowCount = rows ? Math.min(readPointer(view, rows + 12), 300) : 0;
    const topFriends = new Set();
    const topFriendNames = new Set();
    const friendSkins = new Set();
    const skinCounts = new Map();
    const rowById = new Map();
    for (let index = 0; index < rowCount; index++) {
      const row = readPointer(view, rows + 16 + index * 4);
      if (!row) continue;
      let id = -1;
      let flags = 0;
      let skin = 0;
      try {
        id = view.getUint16(row + 0x26, true);
        flags = view.getUint8(row + 0x18);
        skin = view.getUint8(row + 0x19);
      } catch {
        continue;
      }
      const entry = {
        id,
        flags,
        skin,
        friend: Boolean(flags & 2),
        mine: Boolean(flags & 1),
        name: readUtf16String(view, readPointer(view, row + 0x20))
      };
      if (id > 0) {
        rowById.set(id, entry);
      }
      if (skin) {
        skinCounts.set(skin, (skinCounts.get(skin) || 0) + 1);
      }
      if (entry.friend) {
        topFriends.add(id);
        if (entry.name && !entry.name.startsWith('<')) {
          topFriendNames.add(entry.name);
        }
        if (entry.skin) {
          friendSkins.add(entry.skin);
        }
      }
    }

    // La pista de skin solo vale si esa skin es exclusiva de un amigo.
    for (const skin of [...friendSkins]) {
      if ((skinCounts.get(skin) || 0) !== 1) {
        friendSkins.delete(skin);
      }
    }

    const list = snakesData ? readPointer(view, snakesData + 0xC) : 0;
    const total = list ? Math.min(readPointer(view, list + 12), 400) : 0;
    // Lo que el parche wasm responde de verdad: es lo que colorea el juego.
    const teamCheck = gameInstance?.exports?.[TEAM_CHECK_EXPORT];
    const teamReason = gameInstance?.exports?.[TEAM_REASON_EXPORT];
    const isMate = typeof teamCheck === 'function'
      ? pointer => { try { return teamCheck(pointer); } catch { return -1; } }
      : () => -1;
    const reasonOf = typeof teamReason === 'function'
      ? pointer => { try { return teamReason(pointer) | 0; } catch { return -1; } }
      : () => -1;
    const snakes = [];
    for (let index = 0; index < total; index++) {
      const pointer = readPointer(view, list + 16 + index * 4);
      if (!pointer) continue;
      let id = -1;
      let flags = 0;
      try {
        id = view.getUint16(pointer + 0xC, true);
        flags = view.getUint32(pointer + 0x1C, true);
      } catch {
        continue;
      }
      // Nombre: primero el del propio gusano; si no es legible, el de la
      // tabla de posiciones para ese id (misma persona en el servidor).
      const row = rowById.get(id);
      const own = readUtf16String(view, readPointer(view, pointer + 0x114));
      let name = own && !own.startsWith('<') ? own : '';
      if (!name && row && row.name && !row.name.startsWith('<')) {
        name = row.name;
      }
      snakes.push({
        pointer,
        id,
        flags,
        hasAlliaes: readByte(view, pointer + 0xBC) || 0,
        name,
        ownName: own,
        row,
        skin: readByte(view, pointer + 0x90) || 0,
        mass: readPointer(view, pointer + 0x118),
        color: colorOf(id),
        mate: isMate(pointer),
        reason: reasonOf(pointer)
      });
    }

    return {
      arena, groupNames, partyIds, partyNames, myId, myColor,
      topRows: rowCount, topFriends, topFriendNames, friendSkins, rowById,
      isAllFriends: readByte(view, arena + 0x9C) === 1,
      teamMode: readByte(view, arena + 0xA4) === 1,
      snakes
    };
  }

  // Bits que devuelve lbsTeamReason, en el mismo orden que las señales.
  const REASON_LETTERS = [
    [1, 'G'], [2, 'P'], [4, 'N'], [8, 'M'], [16, 'T'], [32, 'R'], [64, 'S'], [128, 'X']
  ];

  function reasonLetters(reason) {
    if (!(reason > 0)) {
      return '?';
    }
    const letters = REASON_LETTERS
      .filter(([bit]) => reason & bit)
      .map(([, letter]) => letter);
    return letters.join('') || '?';
  }

  function snakeSignals(snapshot, snake) {
    const letters = [];
    if (snake.flags & 2) letters.push('F');           // amigo del servidor
    if (snake.hasAlliaes) letters.push('A');          // hasAlliaes
    const hasName = Boolean(snake.name) && !snake.name.startsWith('<');
    if (hasName && snapshot.groupNames.includes(snake.name)) letters.push('G'); // grupo
    if (snake.id > 0 && snapshot.partyIds.includes(snake.id)) letters.push('P');  // party (id)
    if (hasName && snapshot.partyNames.includes(snake.name)) letters.push('N');  // party (nombre)
    if (snapshot.myColor && snake.color === snapshot.myColor) letters.push('M'); // minimapa
    if (snapshot.topFriends.has(snake.id)) letters.push('T');          // tabla (id)
    if (snake.name && snapshot.topFriendNames.has(snake.name)) letters.push('R'); // tabla (nombre)
    if (!snake.row && snake.skin && snapshot.friendSkins.has(snake.skin)) letters.push('S'); // tabla (skin)
    if (snapshot.isAllFriends) letters.push('X');                      // arena de amigos
    return letters.join('') || '—';
  }

  function updateDebugPanel(snapshotOverride) {
    const panel = document.getElementById('lbs-debug-overlay');
    if (!panel) {
      return;
    }
    if (!settings.debugPanel) {
      panel.hidden = true;
      return;
    }
    const snapshot = snapshotOverride || snapshotArena();
    panel.hidden = false;
    if (!snapshot) {
      panel.textContent = 'Diagnóstico: esperando una partida…';
      return;
    }
    const lines = [];
    const signals = snapshot.snakes.map(snake => snakeSignals(snapshot, snake));
    const matched = signals.filter(text => text !== '—').length;
    const signalled = letter => signals.filter(text => text.includes(letter)).length;
    lines.push(
      `arena ✓ · grupo ${snapshot.groupNames.length} · party ${snapshot.partyIds.length}/` +
      `${snapshot.partyNames.length} · tabla ${snapshot.topRows} (${snapshot.topFriends.size} amigos)`
    );
    lines.push(
      `señales: F ${signalled('F')} · A ${signalled('A')} · G ${signalled('G')} · ` +
      `P ${signalled('P')} · N ${signalled('N')} · M ${signalled('M')} · T ${signalled('T')} · ` +
      `R ${signalled('R')} · S ${signalled('S')} · X ${snapshot.isAllFriends ? 1 : 0} · ` +
      `equipo ${snapshot.teamMode ? 'sí' : 'no'} · ` +
      `reconocidos ${matched}/${snapshot.snakes.length}`
    );
    const friendRows = [...snapshot.rowById.values()].filter(row => row.friend);
    if (friendRows.length) {
      lines.push(`amigos en tabla: ${friendRows.slice(0, 8).map(row =>
        `${row.id}:${(row.name || '?').slice(0, 10)}#${row.skin}`
      ).join(' · ')}`);
    }
    const ordered = snapshot.snakes
      .slice()
      .sort((left, right) => (right.mass || 0) - (left.mass || 0))
      .slice(0, 14);
    for (const snake of ordered) {
      const mine = snake.id === snapshot.myId ? '*' : ' ';
      const name = (snake.name || '?').slice(0, 14).padEnd(14, ' ');
      // Lo que la tabla dice de este gusano: confirma si los ids coinciden.
      const row = snake.row;
      const tag = row ? ` tabla:${row.friend ? 'amigo' : 'no'}` : ' sin-fila';
      const mate = snake.mate === 1
        ? ` EQUIPO:${reasonLetters(snake.reason)}`
        : (snake.mate === 0 ? '' : ' ?wasm');
      lines.push(
        `${mine}${name} ${String(snake.id).padStart(3)} k${String(snake.skin).padStart(2)}` +
        ` ${snakeSignals(snapshot, snake)}${tag}${mate}`
      );
    }
    panel.textContent = lines.join('\n');
  }

  function dumpArena() {
    const memory = gameInstance?.exports?.memory;
    if (!memory) {
      console.warn('[LBS Vision] Todavía no hay instancia del juego.');
      return null;
    }
    const view = new DataView(memory.buffer);
    const arena = arenaDataPointer(view);
    const info = {
      version: VERSION,
      arenaData: arena,
      teamStatic: stats.teamStatic
    };
    if (!arena) {
      console.log('[LBS Vision] Arena sin datos (¿menú o carga?).', info);
      return info;
    }
    info.teamMode = readByte(view, arena + 0xA4);
    info.isAllFriends = readByte(view, arena + 0x9C);
    const group = readPointer(view, arena + 0x14);
    info.group = group ? {
      size: readByte(view, group + 0x14),
      lastInitiator: readUtf16String(view, readPointer(view, group + 0x18)),
      names: readPointerList(view, readPointer(view, group + 0x1C))
        .map(pointer => readUtf16String(view, pointer))
    } : null;
    const hunt = readPointer(view, arena + 0x64);
    if (hunt) {
      info.party = {
        names: readStringArray(view, readPointer(view, hunt + 0x20)),
        ids: readIdArray(view, readPointer(view, hunt + 0x1C))
      };
    }
    const change = readPointer(view, arena + 0x40);
    if (change) {
      info.hasAllies = readByte(view, change + 0x1E);
      info.observers = readPointer(view, change + 0x1C);
    }
    // Tabla de posiciones: el servidor marca aquí a los amigos (bit 2 del
    // byte de flags), el mismo que dibuja el icono junto al nombre.
    const top = readPointer(view, arena + 0x4C);
    const rows = top ? readPointer(view, top + 0x1C) : 0;
    const rowCount = rows ? Math.min(readPointer(view, rows + 12), 200) : 0;
    info.topRows = [];
    for (let index = 0; index < rowCount; index++) {
      const row = readPointer(view, rows + 16 + index * 4);
      if (!row) continue;
      let snakeId = -1;
      let flags = -1;
      try {
        snakeId = view.getUint16(row + 0x26, true);
        flags = view.getUint8(row + 0x18);
      } catch {
        continue;
      }
      info.topRows.push({
        snakeId,
        flags,
        friend: Boolean(flags & 2),
        name: readUtf16String(view, readPointer(view, row + 0x20))
      });
    }

    // Colores del minimapa (Color32 por id de gusano): es la pista de cómo
    // marca el propio juego a los compañeros.
    const miniMap = readPointer(view, arena + 0x44);
    const miniBuffer = miniMap ? readPointer(view, miniMap + 0x14) : 0;
    const miniLength = miniBuffer ? readPointer(view, miniBuffer + 0xC) : 0;
    const miniData = miniBuffer ? readPointer(view, miniBuffer + 0x10) : 0;
    info.minimap = { pointer: miniBuffer, length: miniLength };
    const minimapColorOf = id => {
      if (!miniData || !(id >= 0 && id < Math.min(miniLength, 4096))) {
        return null;
      }
      try {
        return '#' + [0, 1, 2].map(offset =>
          view.getUint8(miniData + id * 4 + offset).toString(16).padStart(2, '0')
        ).join('') + '/' + view.getUint8(miniData + id * 4 + 3);
      } catch {
        return null;
      }
    };

    const snakesData = readPointer(view, arena + 0x6C);
    if (snakesData) {
      info.playerSnake = readPointer(view, snakesData + 0x14);
      try {
        info.playerSnakeId = view.getUint16(info.playerSnake + 0xC, true);
      } catch {
        info.playerSnakeId = -1;
      }
      const teamCheck = gameInstance?.exports?.[TEAM_CHECK_EXPORT];
      const evaluate = typeof teamCheck === 'function'
        ? pointer => { try { return teamCheck(pointer); } catch { return null; } }
        : () => null;
      const snakes = readPointerList(view, readPointer(view, snakesData + 0xC));
      info.snakes = snakes.filter(Boolean).map(pointer => ({
        ptr: pointer,
        id: (() => { try { return view.getUint16(pointer + 0xC, true); } catch { return -1; } })(),
        flags: readPointer(view, pointer + 0x1C),
        hasAlliaes: readByte(view, pointer + 0xBC),
        teamCheck: evaluate(pointer),
        minimapColor: minimapColorOf((() => {
          try { return view.getUint16(pointer + 0xC, true); } catch { return -1; }
        })()),
        mass: readPointer(view, pointer + 0x118),
        name: readUtf16String(view, readPointer(view, pointer + 0x114))
      }));
    }
    console.log('[LBS Vision] Volcado de arena:', info);
    console.info('[LBS Vision] JSON copiable: ' + JSON.stringify(info));
    return info;
  }

  /* ══════════════════════ interfaz (menú de Tab) ══════════════════════ */

  function showToast(message, duration = 1000) {
    const toast = document.getElementById('lbs-vision-toast');
    if (!toast) {
      return;
    }
    toast.textContent = message;
    toast.classList.add('lbs-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('lbs-visible'), duration);
  }

  function addStyles() {
    if (document.getElementById('lbs-vision-style')) {
      return;
    }
    const style = document.createElement('style');
    style.id = 'lbs-vision-style';
    style.textContent = `
      #lbs-vision-toast {
        position: fixed !important; top: 18px !important; left: 50% !important;
        z-index: 2147483647 !important; padding: 9px 14px !important;
        border: 1px solid rgba(255,255,255,.25) !important; border-radius: 9px !important;
        color: #fff !important; background: rgba(7,12,20,.94) !important;
        box-shadow: 0 6px 24px rgba(0,0,0,.42) !important;
        font: 600 14px/1.2 Arial,sans-serif !important; opacity: 0 !important;
        pointer-events: none !important; transform: translateX(-50%) translateY(-7px) !important;
        transition: opacity .13s ease, transform .13s ease !important;
      }
      #lbs-vision-toast.lbs-visible {
        opacity: 1 !important; transform: translateX(-50%) translateY(0) !important;
      }
      #lbs-vision-menu {
        position: fixed !important; inset: 0 !important; z-index: 2147483647 !important;
        display: none !important; align-items: center !important; justify-content: center !important;
        padding: 20px !important; color: #eef6ff !important;
        background: rgba(2,6,12,.72) !important; backdrop-filter: blur(4px) !important;
        pointer-events: auto !important; font-family: Arial,sans-serif !important;
      }
      #lbs-vision-menu.lbs-open { display: flex !important; }
      #lbs-vision-menu, #lbs-vision-menu * { box-sizing: border-box !important; }
      #lbs-vision-menu .lbs-card {
        width: min(460px, calc(100vw - 30px)) !important;
        max-height: calc(100vh - 30px) !important; overflow-y: auto !important;
        padding: 22px !important; border: 1px solid rgba(255,255,255,.2) !important;
        border-radius: 15px !important;
        background: linear-gradient(145deg,rgba(29,41,59,.99),rgba(8,14,23,.99)) !important;
        box-shadow: 0 24px 80px rgba(0,0,0,.65) !important;
      }
      #lbs-vision-menu .lbs-header, #lbs-vision-menu .lbs-toggle {
        display: flex !important; align-items: center !important;
        justify-content: space-between !important; gap: 16px !important;
      }
      #lbs-vision-menu .lbs-header { margin-bottom: 19px !important; }
      #lbs-vision-menu h2 { margin: 0 !important; color: #fff !important; font-size: 21px !important; }
      #lbs-vision-menu .lbs-close {
        width: 35px !important; height: 35px !important; padding: 0 !important;
        border: 1px solid rgba(255,255,255,.18) !important; border-radius: 8px !important;
        color: #fff !important; background: rgba(255,255,255,.08) !important;
        font-size: 22px !important; cursor: pointer !important;
      }
      #lbs-vision-menu .lbs-current {
        padding: 11px 13px !important; border: 1px solid rgba(77,179,255,.22) !important;
        border-radius: 9px !important; color: #cceaff !important;
        background: rgba(77,179,255,.08) !important; font-size: 13px !important;
      }
      #lbs-vision-menu .lbs-current strong { color: #73c4ff !important; }
      #lbs-vision-menu .lbs-toggle {
        margin-top: 13px !important; padding: 15px 0 !important;
        border-top: 1px solid rgba(255,255,255,.11) !important;
        border-bottom: 1px solid rgba(255,255,255,.11) !important;
        font-size: 14px !important; font-weight: 700 !important;
      }
      #lbs-vision-menu .lbs-toggle-copy small {
        display: block !important; margin-top: 4px !important; color: #91a6be !important;
        font-size: 11px !important; font-weight: 400 !important; line-height: 1.35 !important;
      }
      #lbs-vision-menu .lbs-toggle-actions {
        display: flex !important; align-items: center !important; gap: 9px !important;
      }
      #lbs-vision-menu .lbs-gear {
        width: 34px !important; height: 34px !important; padding: 0 !important;
        border: 1px solid rgba(255,255,255,.18) !important; border-radius: 8px !important;
        color: #dcecff !important; background: rgba(255,255,255,.07) !important;
        font-size: 18px !important; line-height: 1 !important; cursor: pointer !important;
      }
      #lbs-vision-menu .lbs-gear:hover,
      #lbs-vision-menu .lbs-gear[aria-expanded="true"] {
        border-color: rgba(77,179,255,.58) !important;
        color: #73c4ff !important; background: rgba(77,179,255,.13) !important;
      }
      #lbs-vision-menu input[type="checkbox"] {
        flex: 0 0 auto !important; width: 20px !important; height: 20px !important;
        accent-color: #4db3ff !important; cursor: pointer !important;
      }
      #lbs-vision-menu .lbs-panel {
        margin-top: -1px !important; padding: 4px 13px 9px !important;
        border: 1px solid rgba(77,179,255,.2) !important; border-radius: 0 0 10px 10px !important;
        background: rgba(77,179,255,.055) !important;
      }
      #lbs-vision-menu .lbs-panel[hidden] { display: none !important; }
      #lbs-vision-menu .lbs-subtoggle {
        display: flex !important; align-items: center !important;
        justify-content: space-between !important; gap: 16px !important;
        padding: 10px 0 !important; color: #dbe9f8 !important;
        font-size: 13px !important; font-weight: 700 !important; cursor: pointer !important;
      }
      #lbs-vision-menu .lbs-panel .lbs-group + .lbs-group {
        border-top: 1px solid rgba(255,255,255,.1) !important;
      }
      #lbs-vision-menu .lbs-subtoggle small {
        display: block !important; margin-top: 3px !important; color: #91a6be !important;
        font-size: 11px !important; font-weight: 400 !important; line-height: 1.35 !important;
      }
      #lbs-vision-menu .lbs-subcontrols {
        display: flex !important; align-items: center !important; gap: 10px !important;
      }
      #lbs-vision-menu input[type="color"] {
        flex: 0 0 auto !important; width: 38px !important; height: 30px !important;
        padding: 2px !important; border: 1px solid rgba(255,255,255,.24) !important;
        border-radius: 7px !important; background: rgba(255,255,255,.07) !important;
        cursor: pointer !important;
      }
      #lbs-vision-menu input[type="color"]::-webkit-color-swatch-wrapper { padding: 0 !important; }
      #lbs-vision-menu input[type="color"]::-webkit-color-swatch {
        border: 0 !important; border-radius: 4px !important;
      }
      #lbs-vision-menu .lbs-width-row {
        display: grid !important; grid-template-columns: 92px 1fr !important;
        align-items: center !important; gap: 10px !important;
        padding: 0 0 11px !important; color: #a9bad0 !important;
        font-size: 11px !important; font-weight: 700 !important;
      }
      #lbs-vision-menu .lbs-width-row output {
        color: #73c4ff !important; font-variant-numeric: tabular-nums !important;
      }
      #lbs-vision-menu input[type="range"] {
        width: 100% !important; min-width: 0 !important;
        accent-color: #4db3ff !important; cursor: pointer !important;
      }
      #lbs-vision-menu .lbs-note {
        margin-top: 14px !important; color: #91a6be !important;
        font-size: 12px !important; line-height: 1.5 !important;
      }
      #lbs-vision-menu .lbs-note b { color: #cfe3f7 !important; }
      #lbs-vision-menu .lbs-reload {
        margin-top: 10px !important; width: 100% !important; padding: 9px !important;
        border: 1px solid rgba(77,179,255,.55) !important; border-radius: 8px !important;
        color: #eaf6ff !important; background: rgba(77,179,255,.2) !important;
        font: 700 13px/1 Arial,sans-serif !important; cursor: pointer !important;
      }
      #lbs-vision-menu .lbs-reload[hidden] { display: none !important; }
      #lbs-vision-menu .lbs-status {
        margin-top: 16px !important; padding: 11px !important;
        border: 1px solid rgba(255,255,255,.1) !important; border-radius: 8px !important;
        color: #a9bad0 !important; background: rgba(0,0,0,.18) !important;
        font-size: 12px !important; line-height: 1.55 !important;
      }
      #lbs-debug-overlay {
        position: fixed !important; left: 10px !important; bottom: 10px !important;
        z-index: 2147483000 !important; margin: 0 !important;
        padding: 8px 10px !important; max-width: 66vw !important;
        color: #c9f7d6 !important; background: rgba(5,10,16,.88) !important;
        border: 1px solid rgba(120,223,161,.35) !important; border-radius: 8px !important;
        font: 500 10.5px/1.4 ui-monospace,Menlo,Consolas,monospace !important;
        white-space: pre !important; pointer-events: none !important;
      }
      #lbs-debug-overlay[hidden] { display: none !important; }
      #lbs-vision-menu .lbs-ok { color: #78dfa1 !important; }
      #lbs-vision-menu .lbs-wait { color: #ffbd77 !important; }
      #lbs-vision-menu .lbs-error { color: #ff8585 !important; }
      #lbs-vision-menu .lbs-hint { color: #91a6be !important; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function setMenuOpen(open) {
    const menu = document.getElementById('lbs-vision-menu');
    if (!menu) {
      return;
    }
    menuOpen = Boolean(open);
    menu.classList.toggle('lbs-open', menuOpen);
    menu.setAttribute('aria-hidden', String(!menuOpen));
    updateMenu();
  }

  function updateMenu() {
    const menu = document.getElementById('lbs-vision-menu');
    if (!menu) {
      return;
    }
    const q = selector => menu.querySelector(selector);

    q('#lbs-zoom-wheel').checked = settings.zoomWheelEnabled;
    q('#lbs-hide-pets').checked = settings.hidePetNames;
    q('#lbs-hide-jujas').checked = settings.hideJujaNames;
    q('#lbs-contour-enabled').checked = settings.contourEnabled;
    q('#lbs-contour-own').checked = settings.contourOwn;
    q('#lbs-contour-others').checked = settings.contourOthers;
    q('#lbs-contour-friends').checked = settings.contourFriends;
    q('#lbs-debug-panel').checked = settings.debugPanel;
    q('#lbs-hide-roots').checked = settings.hideWaterRoots;
    q('#lbs-contour-own-color').value = settings.contourOwnColor;
    q('#lbs-contour-others-color').value = settings.contourOthersColor;
    q('#lbs-contour-own-width').value = String(settings.contourOwnWidth);
    q('#lbs-contour-others-width').value = String(settings.contourOthersWidth);
    q('#lbs-contour-own-width-value').textContent = Number(settings.contourOwnWidth).toFixed(2);
    q('#lbs-contour-others-width-value').textContent = Number(settings.contourOthersWidth).toFixed(2);
    q('#lbs-current-zoom').textContent = `${settings.viewPercent}%`;

    const contourGear = q('#lbs-contour-gear');
    const contourPanel = q('#lbs-contour-panel');
    contourGear.setAttribute('aria-expanded', String(contourPanelOpen));
    contourPanel.hidden = !contourPanelOpen;

    const namesGear = q('#lbs-names-gear');
    const namesPanel = q('#lbs-names-panel');
    namesGear.setAttribute('aria-expanded', String(namesPanelOpen));
    namesPanel.hidden = !namesPanelOpen;

    q('#lbs-reload').hidden = !reloadNeeded;

    const status = q('#lbs-native-status');
    const parts = [];
    const failure = stats.patchError || stats.zoomError || stats.contourError;
    if (failure) {
      parts.push(`<span class="lbs-error">Error: ${failure}</span>`);
      const found = stats.indices;
      parts.push(
        `<span class="lbs-hint">Firmas: cámara ${found.camera} · contorno ${found.shadow} · ` +
        `suelo ${found.groundUpdate} · decorados ${found.decorValid}</span>`
      );
    }
    if (stats.scaleReady && stats.contourReady) {
      status.className = 'lbs-ok';
      const found = stats.indices;
      parts.push(
        `Zoom y contorno nativos conectados · v${VERSION} ` +
        `<span class="lbs-hint">(build detectado: cámara ${found.camera}, contorno ${found.shadow})</span>`
      );
      parts.push(stats.teamSupport
        ? '<span class="lbs-hint">Equipo y aliados: nombre, id, minimapa y tabla de posiciones ✓</span>'
        : '<span class="lbs-hint">Equipo y aliados: no disponibles en este build</span>');
      const summary = summaryText();
      if (summary) {
        parts.push(`<span class="lbs-hint">${summary}</span>`);
      }
    } else {
      status.className = 'lbs-wait';
      parts.push(stats.patchBuilt
        ? 'Esperando la instancia del juego…'
        : 'Esperando el WebAssembly del juego…');
    }
    if (!activePetKeys().length) {
      parts.push('<span class="lbs-hint">Nombres: sin ocultar</span>');
    } else if (stats.petsPatched) {
      const names = stats.petTargets.map(target =>
        target.key === 'pets' ? 'mascotas' : 'jujas'
      );
      parts.push(`Nombres ocultos: ${names.join(' + ')} ✓`);
    } else if (stats.patchAttempted) {
      parts.push('<span class="lbs-hint">Nombres: parche no aplicado (build no reconocido)</span>');
    } else {
      parts.push('<span class="lbs-hint">Nombres: pendiente de cargar el juego</span>');
    }
    if (settings.hideWaterRoots) {
      if (stats.rootsFilter) {
        parts.push('Raíces del agua: quitadas ✓');
      } else if (stats.patchAttempted) {
        parts.push('<span class="lbs-hint">Raíces del agua: no disponibles en este build</span>');
      } else {
        parts.push('<span class="lbs-hint">Raíces del agua: pendiente de cargar el juego</span>');
      }
    }
    status.innerHTML = parts.join('<br>');
  }

  function ensureDebugOverlay() {
    if (document.getElementById('lbs-debug-overlay')) {
      return;
    }
    const overlay = document.createElement('pre');
    overlay.id = 'lbs-debug-overlay';
    overlay.hidden = true;
    document.body.appendChild(overlay);
  }

  function ensureUi() {
    if (!document.body) {
      return false;
    }
    ensureDebugOverlay();
    if (!document.getElementById('lbs-vision-toast')) {
      const toast = document.createElement('div');
      toast.id = 'lbs-vision-toast';
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    if (!document.getElementById('lbs-vision-menu')) {
      const menu = document.createElement('div');
      menu.id = 'lbs-vision-menu';
      menu.setAttribute('role', 'dialog');
      menu.setAttribute('aria-hidden', 'true');
      menu.innerHTML = `
        <div class="lbs-card">
          <div class="lbs-header">
            <h2>Opciones</h2>
            <button class="lbs-close" type="button" data-action="close" aria-label="Cerrar">×</button>
          </div>

          <div class="lbs-current">
            Zoom actual: <strong id="lbs-current-zoom">100%</strong>
          </div>

          <label class="lbs-toggle" for="lbs-zoom-wheel">
            <span class="lbs-toggle-copy">
              Zoom con la rueda
              <small>Activa o desactiva solamente los cambios de zoom con la rueda.</small>
            </span>
            <input id="lbs-zoom-wheel" type="checkbox">
          </label>

          <label class="lbs-toggle">
            <span class="lbs-toggle-copy">
              Nombres de mascotas
              <small>Quita el nombre que flota sobre las mascotas (jujas); deja el del gusano.</small>
            </span>
            <span class="lbs-toggle-actions">
              <button id="lbs-names-gear" class="lbs-gear" type="button"
                data-action="names-settings" aria-label="Configurar nombres"
                aria-controls="lbs-names-panel" aria-expanded="false">⚙</button>
              <input id="lbs-hide-pets" type="checkbox" aria-label="Ocultar nombres de mascotas">
            </span>
          </label>

          <div id="lbs-names-panel" class="lbs-panel" hidden>
            <label class="lbs-subtoggle" for="lbs-hide-jujas">
              <span>Jujas (jugadores insecto)<small>También quita el nombre de las jujas.</small></span>
              <input id="lbs-hide-jujas" type="checkbox" aria-label="Ocultar nombres de jujas">
            </label>
            <p class="lbs-note">Este ajuste se aplica al cargar el WebAssembly: hay que <b>recargar</b> la página.</p>
          </div>

          <label class="lbs-toggle">
            <span class="lbs-toggle-copy">
              Contorno
              <small>Mantiene visible el contorno completo nativo del gusano.</small>
            </span>
            <span class="lbs-toggle-actions">
              <button id="lbs-contour-gear" class="lbs-gear" type="button"
                data-action="contour-settings" aria-label="Configurar contorno"
                aria-controls="lbs-contour-panel" aria-expanded="false">⚙</button>
              <input id="lbs-contour-enabled" type="checkbox" aria-label="Activar contorno">
            </span>
          </label>

          <div id="lbs-contour-panel" class="lbs-panel" hidden>
            <div class="lbs-group">
              <div class="lbs-subtoggle">
                <span>Mi gusano y amigos<small>El mismo contorno que ven tus amigos, también para ti.</small></span>
                <span class="lbs-subcontrols">
                  <input id="lbs-contour-own-color" type="color" aria-label="Color de mi contorno y el de mis amigos">
                  <input id="lbs-contour-own" type="checkbox" aria-label="Contorno de mi gusano y mis amigos">
                </span>
              </div>
              <label class="lbs-width-row" for="lbs-contour-own-width">
                <span>Ancho: <output id="lbs-contour-own-width-value">2.00</output></span>
                <input id="lbs-contour-own-width" type="range" min="0" max="8" step="0.25">
              </label>
              <label class="lbs-subtoggle" for="lbs-contour-friends">
                <span>Incluir a mis amigos y aliados<small>Amigos del juego, compañeros de equipo y quienes se unen a ti.</small></span>
                <input id="lbs-contour-friends" type="checkbox" aria-label="Incluir amigos en mi contorno">
              </label>
            </div>
            <div class="lbs-group">
              <div class="lbs-subtoggle">
                <span>Otros jugadores<small>Visibilidad, color y ancho exterior de los demás.</small></span>
                <span class="lbs-subcontrols">
                  <input id="lbs-contour-others-color" type="color" aria-label="Color de otros contornos">
                  <input id="lbs-contour-others" type="checkbox" aria-label="Contorno de otros gusanos">
                </span>
              </div>
              <label class="lbs-width-row" for="lbs-contour-others-width">
                <span>Ancho: <output id="lbs-contour-others-width-value">2.00</output></span>
                <input id="lbs-contour-others-width" type="range" min="0" max="8" step="0.25">
              </label>
            </div>
          </div>

          <label class="lbs-toggle">
            <span class="lbs-toggle-copy">
              Raíces del agua
              <small>Quita las raíces que el juego dibuja por encima del gusano en los caminos de agua. Se aplica al cargar el WebAssembly: hay que recargar.</small>
            </span>
            <input id="lbs-hide-roots" type="checkbox" aria-label="Quitar las raíces del agua">
          </label>

          <div class="lbs-note">
            El contorno reutiliza el resaltado completo del modo espectador y permite elegir colores y
            anchos exteriores separados; no dibuja círculos ni hitboxes.

            El terreno, las raíces, las rocas y las decoraciones no se modifican.

            La rueda usa el zoom real entre −100% y 200%.
          </div>

          <button id="lbs-reload" class="lbs-reload" type="button" data-action="reload" hidden>
            Recargar para aplicar los nombres
          </button>

          <label class="lbs-toggle">
            <span class="lbs-toggle-copy">
              Diagnóstico en pantalla
              <small>F amigo · A aliado · G grupo · P party (id) · N party (nombre) · M mismo color · T tabla (id) · R tabla (nombre) · S tabla (skin) · X todos amigos. La marca EQUIPO:… al final indica qué señales usó el contorno.</small>
            </span>
            <input id="lbs-debug-panel" type="checkbox" aria-label="Activar diagnóstico en pantalla">
          </label>

          <div class="lbs-status">
            <div id="lbs-native-status"></div>
            <div><strong>Tab</strong>: abrir/cerrar · <strong>Esc</strong>: cerrar · <strong>F8</strong>: volcado</div>
          </div>
        </div>
      `;
      menu.addEventListener('pointerdown', event => event.stopPropagation());
      menu.addEventListener('click', event => {
        event.stopPropagation();
        if (event.target.closest('[data-action="close"]')) {
          setMenuOpen(false);
          return;
        }
        if (event.target.closest('[data-action="reload"]')) {
          location.reload();
          return;
        }
        const contourTrigger = event.target.closest('[data-action="contour-settings"]');
        if (contourTrigger) {
          // Evita que el <label> de la fila active su checkbox.
          event.preventDefault();
          contourPanelOpen = !contourPanelOpen;
          updateMenu();
          return;
        }
        const namesTrigger = event.target.closest('[data-action="names-settings"]');
        if (namesTrigger) {
          event.preventDefault();
          namesPanelOpen = !namesPanelOpen;
          updateMenu();
        }
      });

      const bindCheckbox = (selector, apply) => {
        menu.querySelector(selector).addEventListener('change', event => {
          apply(event.target.checked);
          saveSettings();
          updateMenu();
        });
      };
      const markReload = () => {
        reloadNeeded = true;
      };

      menu.querySelector('#lbs-zoom-wheel').addEventListener('change', event => {
        settings.zoomWheelEnabled = event.target.checked;
        saveSettings();
        updateMenu();
      });
      bindCheckbox('#lbs-hide-pets', value => {
        settings.hidePetNames = value;
        markReload();
      });
      bindCheckbox('#lbs-hide-jujas', value => {
        settings.hideJujaNames = value;
        markReload();
      });
      bindCheckbox('#lbs-debug-panel', value => {
        settings.debugPanel = value;
      });
      bindCheckbox('#lbs-hide-roots', value => {
        settings.hideWaterRoots = value;
        markReload();
      });
      bindCheckbox('#lbs-contour-enabled', value => {
        settings.contourEnabled = value;
        applyContourToGame();
      });
      bindCheckbox('#lbs-contour-own', value => {
        settings.contourOwn = value;
        applyContourToGame();
      });
      bindCheckbox('#lbs-contour-others', value => {
        settings.contourOthers = value;
        applyContourToGame();
      });
      bindCheckbox('#lbs-contour-friends', value => {
        settings.contourFriends = value;
        applyContourToGame();
      });
      menu.querySelector('#lbs-contour-own-color').addEventListener('input', event => {
        settings.contourOwnColor = normalizeHexColor(event.target.value);
        applyContourToGame();
        saveSettings();
      });
      menu.querySelector('#lbs-contour-others-color').addEventListener('input', event => {
        settings.contourOthersColor = normalizeHexColor(event.target.value);
        applyContourToGame();
        saveSettings();
      });
      menu.querySelector('#lbs-contour-own-width').addEventListener('input', event => {
        settings.contourOwnWidth = clamp(
          toNumber(event.target.value, DEFAULT_CONTOUR_WIDTH),
          MIN_CONTOUR_WIDTH,
          MAX_CONTOUR_WIDTH
        );
        applyContourToGame();
        saveSettings();
        updateMenu();
      });
      menu.querySelector('#lbs-contour-others-width').addEventListener('input', event => {
        settings.contourOthersWidth = clamp(
          toNumber(event.target.value, DEFAULT_CONTOUR_WIDTH),
          MIN_CONTOUR_WIDTH,
          MAX_CONTOUR_WIDTH
        );
        applyContourToGame();
        saveSettings();
        updateMenu();
      });
      document.body.appendChild(menu);
    }
    updateMenu();
    return true;
  }

  /* ══════════════════════ entrada y teclado ══════════════════════ */

  function pointerIsOverGame(event) {
    const container = document.getElementById('unityContainer') || document.getElementById('canvas');
    if (!container) {
      return false;
    }
    if (event.target instanceof Element && event.target.closest('#lbs-vision-menu')) {
      return false;
    }
    const rect = container.getBoundingClientRect();
    return event.clientX >= rect.left && event.clientX <= rect.right &&
      event.clientY >= rect.top && event.clientY <= rect.bottom;
  }

  function setViewPercent(value, showMessage = true) {
    settings.viewPercent = clamp(toNumber(value, 100), MIN_VIEW, MAX_VIEW);
    applyScaleToGame();
    saveSettings();
    updateMenu();
    if (showMessage && !menuOpen) {
      showToast(`Zoom nativo: ${settings.viewPercent}%`);
    }
  }

  function onWheel(event) {
    if (!settings.zoomWheelEnabled || menuOpen || !pointerIsOverGame(event)) {
      return;
    }
    const delta = Number(event.deltaY);
    if (!delta) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    setViewPercent(settings.viewPercent + (delta > 0 ? -VIEW_STEP : VIEW_STEP));
  }

  function onKeydown(event) {
    if (event.code === 'Tab' || event.key === 'Tab' || event.keyCode === 9) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) {
        setMenuOpen(!menuOpen);
      }
      return;
    }
    if (menuOpen && (event.code === 'Escape' || event.key === 'Escape')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      setMenuOpen(false);
      return;
    }
    if (menuOpen) {
      event.stopImmediatePropagation();
    }
  }

  function onDiagnosticKey(event) {
    if (event.key === 'F8' || event.code === 'F8') {
      event.preventDefault();
      const info = dumpArena();
      const count = info?.snakes ? info.snakes.length : 0;
      showToast(`Volcado de arena: ${count} gusanos (consola)`, 2400);
    }
  }

  function onKeyup(event) {
    if (event.code === 'Tab' || event.key === 'Tab' || event.keyCode === 9) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }

  function initializeUi() {
    if (ensureUi()) {
      showToast(`Little Big Snake ${VERSION} · Tab: opciones`, 3200);
    }
  }

  /* Debe ejecutarse antes de que Unity descargue y compile web.wasm. */
  installWasmHooks();
  addStyles();
  window.addEventListener('keydown', onKeydown, true);
  window.addEventListener('keyup', onKeyup, true);
  document.addEventListener('keydown', onKeydown, true);
  document.addEventListener('keyup', onKeyup, true);
  window.addEventListener('wheel', onWheel, { capture: true, passive: false });
  window.addEventListener('keydown', onDiagnosticKey, true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeUi, { once: true });
  } else {
    initializeUi();
  }

  window.setInterval(() => {
    ensureUi();
    updateMenu();
    updateDebugPanel();
  }, 750);

  // Pequeña API para depurar desde la consola.
  window.__LBS_VISION__ = {
    version: VERSION,
    settings,
    stats,
    buildPatchedModule,
    dumpArena, snapshotArena, snakeSignals, updateDebugPanel,
    arenaSummary
  };
})();

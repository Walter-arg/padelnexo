import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

import { resolveTimePickerTick } from "../utils/timeOfDay";

// `target` puede ser legitimamente un valor "falsy" (ej. el indice 0 de una
// franja en CreateLeagueScreen.js), asi que "esta abierto" se chequea contra
// null/undefined, nunca con Boolean(target) (que trataria el indice 0 como
// "cerrado").
function hasOpenTarget(target) {
  return target !== null && target !== undefined;
}

// Hook comun para los selectores de hora (DateTimePicker nativo, mode="time")
// de esta app: CreateLeagueScreen.js, LeagueFixtureScreen.js,
// TournamentFixtureScreen.js y TournamentZonePlanningScreen.js tenian cada
// una su propia version de este mismo patron, con el mismo bug (ver
// src/utils/timeOfDay.js, isSuspiciousEpochDate: el picker nativo puede
// disparar onChange con una fecha "epoch" espurea en iOS, que en Argentina
// se ve como 21:00, y cada pantalla lo guardaba como si fuera una seleccion
// real del usuario).
//
// Que hace (la decision de que hacer con cada tick vive en la funcion pura
// resolveTimePickerTick, testeada en src/utils/__tests__/timeOfDay.test.js;
// este hook es sobre todo glue code de estado):
//  - Mantiene el valor "en progreso" (draftValue) en un estado LOCAL propio
//    del picker mientras esta abierto, en vez de escribirlo en el estado
//    grande de la pantalla en cada tick del spinner de iOS (que dispara
//    onChange muchas veces por segundo mientras se scrollea). Asi, mientras
//    el usuario scrollea, el resto de la pantalla no se re-renderiza en
//    cada tick - justo la condicion que hacia mas probable el bug de la
//    fecha epoch espurea.
//  - En Android, el dialogo nativo es de un solo toque: confirma al
//    instante (ahi no hace falta el paso intermedio).
//  - En iOS, confirma (onConfirm) al tocar "Listo". Como estas pantallas no
//    tienen un backdrop de modal (el picker se renderiza en linea, no como
//    una hoja flotante con fondo tocable), la unica otra forma real de
//    "cerrarlo sin tocar Listo" es que el usuario navegue para atras con el
//    picker todavia abierto - por eso, al desmontarse con un valor elegido
//    sin confirmar todavia, este hook lo guarda igual en vez de perderlo
//    (ver el useEffect de limpieza mas abajo). Nunca se pierde el ultimo
//    valor elegido, salvo un cancelar explicito (Android "Cancelar", que
//    entrega selectedDate=undefined porque todavia no se habia elegido
//    nada).
//
// `onConfirm(target, value)` se llama con el valor final ("HH:mm") - ahi es
// donde cada pantalla hace su propia validacion de conflictos (Alert
// "Horario con conflicto... ¿Asignar igual?") o aplica el valor directo, sin
// que se dispare en cada tick.
export function useTimePickerDraft(onConfirm) {
  const [target, setTarget] = useState(null);
  const [draftValue, setDraftValue] = useState("");

  // onConfirm puede ser una funcion nueva en cada render del componente que
  // llama a este hook (lo usual con closures que leen el estado mas
  // reciente de la pantalla) - se guarda en un ref para no obligar al
  // llamador a memoizarla con useCallback.
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  // Refs espejo de target/draftValue, para poder leer el valor MAS
  // RECIENTE desde la funcion de limpieza del useEffect de abajo (un
  // closure de efecto que dependiera directo de target/draftValue en vez de
  // sus refs quedaria "congelado" con los valores que tenian en el momento
  // en que se creo ese efecto, no los del momento real del desmontaje).
  const targetRef = useRef(target);
  targetRef.current = target;
  const draftValueRef = useRef(draftValue);
  draftValueRef.current = draftValue;

  const open = useCallback(
    (targetData, currentValue = "") => {
      // Si ya habia un picker abierto con algo elegido sin confirmar (no
      // deberia pasar en el uso normal, pero por si acaso), se guarda antes
      // de pasar al siguiente en vez de perderlo.
      if (hasOpenTarget(target) && draftValue) {
        onConfirmRef.current(target, draftValue);
      }
      setTarget(targetData);
      setDraftValue(currentValue || "");
    },
    [target, draftValue]
  );

  const discard = useCallback(() => {
    setTarget(null);
    setDraftValue("");
  }, []);

  // Confirma el valor elegido (boton "Listo") y cierra.
  const confirm = useCallback(() => {
    if (hasOpenTarget(target) && draftValue) {
      onConfirmRef.current(target, draftValue);
    }
    setTarget(null);
    setDraftValue("");
  }, [target, draftValue]);

  const handleChange = useCallback(
    (_, selectedDate) => {
      const result = resolveTimePickerTick({
        selectedDate,
        platformIsIOS: Platform.OS === "ios",
        hasTarget: hasOpenTarget(target),
      });

      if (result.action === "ignore") {
        return;
      }

      if (result.action === "discard") {
        setTarget(null);
        setDraftValue("");
        return;
      }

      if (result.action === "confirm") {
        onConfirmRef.current(target, result.value);
        setTarget(null);
        setDraftValue("");
        return;
      }

      setDraftValue(result.value);
    },
    [target]
  );

  useEffect(() => {
    return () => {
      if (hasOpenTarget(targetRef.current) && draftValueRef.current) {
        onConfirmRef.current(targetRef.current, draftValueRef.current);
      }
    };
    // Solo al desmontar (ver refs arriba): no se quiere que esto se vuelva a
    // disparar en cada cambio de target/draftValue, solo al salir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { target, draftValue, open, confirm, discard, handleChange };
}

// 元版の画面と、地図・レーダー・StopWatchの部品（../app.js）をつなぐところ
import { useEffect, useRef, useSyncExternalStore } from "react";
import { core } from "../app.js";

export function useCore() {
  useSyncExternalStore(core.subscribe, core.version);
  return core;
}

// index.html の部品を、この場所へ移して出す。画面を離れるときは元の置き場へ戻す
export function Slot({ id }: { id: "home" | "watch" }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const part = document.getElementById(`t-${id}`)!;
    ref.current!.append(part);
    core.go(id);
    return () => {
      document.getElementById("park")!.append(part);
      core.go("");
    };
  }, [id]);
  return <div ref={ref} />;
}

import { useEffect, useRef, useState } from "react";
import { useNavigation } from "react-router";

export default function NavigationProcess() {
  const navigation = useNavigation();
  const [percent, setPercent] = useState(0);
  const [visible, setVisible] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    const busy =
      navigation.state === "loading" || navigation.state === "submitting";
    if (busy) {
      startedRef.current = true;
      setVisible(true);
      setPercent(30);
      const t1 = window.setTimeout(() => setPercent(65), 180);
      const t2 = window.setTimeout(() => setPercent(85), 600);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }

    if (!startedRef.current) {
      return;
    }
    setPercent(100);
    const hideTimer = window.setTimeout(() => {
      startedRef.current = false;
      setVisible(false);
      setPercent(0);
    }, 220);
    return () => {
      window.clearTimeout(hideTimer);
    };
  }, [navigation.state]);

  if (!visible) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 bg-transparent"
    >
      <div
        className="h-full bg-primary transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none"
        style={{ width: `${percent}%`, opacity: percent >= 100 ? 0 : 1 }}
      />
    </div>
  );
}

import { useEffect, useState } from "react";

/**
 * The value, held back until it has stopped changing for `delay` ms.
 *
 * Search boxes on the paged list screens feed their text into a database
 * query, so without this every keystroke would be its own request. The value
 * is returned unchanged on the first render, so the first page still loads
 * immediately.
 */
export function useDebounced<T>(value: T, delay = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

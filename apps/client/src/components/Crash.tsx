import { useEffect } from 'react';
import { useRouteError } from 'react-router';
import { roomConnection } from '../world/net/room-store';

declare global {
  interface Window {
    /** From public/crash.js, which works even when the app can't start. */
    deadairCrash?: (error: unknown) => () => void;
  }
}

/** Shown by the router in place of a page that crashed. */
export function Crash() {
  const error = useRouteError();
  useEffect(() => {
    // The page that crashed has just left its room; reloading must bring the player back in.
    roomConnection.keepSeat();
    return window.deadairCrash?.(error);
  }, [error]);
  return null;
}

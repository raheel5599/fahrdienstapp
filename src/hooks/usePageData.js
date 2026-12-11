import {useCallback, useEffect, useRef, useState} from 'react';
import {supabase} from '../lib/supabase.js';

// A response belongs to exactly one screen/selection, even after rapid navigation.
export function usePageData(scope, load, empty) {
  const [state, setState] = useState(null);
  const sequence = useRef(0);
  const activeScope = useRef(null);
  const enabled = Boolean(scope && supabase);
  const refresh = useCallback(async () => {
    if (!enabled || activeScope.current !== scope) return;
    const request = ++sequence.current;
    setState(previous => ({
      scope, value: previous?.scope === scope ? previous.value : empty, loading: true, error: ''
    }));
    try {
      const value = await load(scope);
      if (request === sequence.current) setState({scope, value, loading: false, error: ''});
    } catch (error) {
      if (request === sequence.current) {
        setState({scope, value: empty, loading: false, error: error.message || 'Laden fehlgeschlagen.'});
      }
    }
  }, [scope, enabled, load, empty]);
  useEffect(() => {
    activeScope.current = scope;
    if (enabled) refresh();
    else setState(null);
    return () => { activeScope.current = null; sequence.current++; };
  }, [scope, enabled, refresh]);
  const current = enabled && state?.scope === scope ? state : null;
  return {...(current?.value ?? empty), loading: current?.loading ?? enabled, error: current?.error || '', refresh};
}

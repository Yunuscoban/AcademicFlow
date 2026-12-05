import { createContext, useContext, useEffect, useState } from 'react';
import { getServiceHealth } from '../api/health.js';

const HealthContext = createContext(null);

export function HealthProvider({ children }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 8000);

    function report(status) {
      if (active) {
        setResult({ attempt, status });
      }
    }

    getServiceHealth(controller.signal)
      .then(report)
      .catch(() => report('apiUnavailable'))
      .finally(() => window.clearTimeout(timeout));

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [attempt]);

  const status = result?.attempt === attempt ? result.status : 'loading';

  return (
    <HealthContext.Provider value={{
      status,
      refresh: () => setAttempt((current) => current + 1),
    }}>
      {children}
    </HealthContext.Provider>
  );
}

export function useHealth() {
  return useContext(HealthContext);
}

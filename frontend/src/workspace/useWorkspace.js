import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { workspaceApi } from '../api/workspace.js';
import { useAuth } from '../context/AuthContext.jsx';

export function useWorkspaceResource(path, load = workspaceApi.read, refreshKey) {
  const { refreshSession } = useAuth();
  const [generation, setGeneration] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    load(path, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ path, load, generation, refreshKey, data });
    }, (error) => {
      if (controller.signal.aborted) return;
      if (error.status === 401) refreshSession();
      setResult({ path, load, generation, refreshKey, error });
    });
    return () => controller.abort();
  }, [path, load, generation, refreshKey, refreshSession]);

  const sameResource = result?.path === path && result?.refreshKey === refreshKey;
  const current = sameResource && result.load === load && result.generation === generation ? result : null;
  return {
    data: current?.data, error: current?.error,
    previousData: sameResource ? result?.data : undefined,
    reload: () => setGeneration((value) => value + 1),
  };
}

export function useWorkspaceMutation() {
  const { refreshSession } = useAuth();
  const running = useRef(null);
  const [pending, setPending] = useState(false);

  useLayoutEffect(() => () => running.current?.abort(), []);

  async function run(operation, onSuccess, onFailure) {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setPending(true);
    try {
      const result = await operation(controller.signal);
      if (!controller.signal.aborted) onSuccess(result);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.status === 401) refreshSession();
      onFailure(error);
    } finally {
      running.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return { run, pending };
}

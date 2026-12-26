export function createQuestionTimer({ onTick, shouldResume }) {
  let accumMs = 0;
  let startedAt = null;
  let rafId = null;

  function getElapsedMs() {
    if (startedAt === null) return accumMs;
    return accumMs + (Date.now() - startedAt);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function pause() {
    if (startedAt !== null) {
      accumMs += Date.now() - startedAt;
      startedAt = null;
    }
    stopLoop();
  }

  function tick() {
    if (startedAt === null) return;
    if (onTick) onTick(getElapsedMs());
    rafId = requestAnimationFrame(tick);
  }

  function resume() {
    if (document.visibilityState === 'hidden') return;
    if (shouldResume && !shouldResume()) return;
    if (startedAt === null) {
      startedAt = Date.now();
    }
    stopLoop();
    tick();
  }

  function reset() {
    pause();
    accumMs = 0;
    if (onTick) onTick(0);
    resume();
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      pause();
    } else {
      resume();
    }
  }

  document.addEventListener('visibilitychange', handleVisibilityChange);

  return {
    getElapsedMs,
    pause,
    resume,
    reset,
    destroy() {
      pause();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    },
  };
}

// B-79 (React 19): lazyRetry renders a loaded chunk at once (React 19 holds a Suspense fallback for 300 ms, QA R-1) and
// keeps the retry behaviour of QA B-4 R-1.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { lazyRetry, Loading, retryFailedLoads } from '../src/components/lazyRetry';

const Panel = ({ n }: { n: number }) => <b>{n}</b>;
const tick = () => new Promise((r) => setTimeout(r));

describe('lazyRetry', () => {
  it('shows the Loading fallback, then the component; one load', async () => {
    const load = vi.fn(async () => ({ default: Panel }));
    const L = lazyRetry(load);
    const html = () => renderToStaticMarkup(<Loading fallback="tải"><L n={1} /></Loading>);
    expect(html()).toBe('tải');
    await tick();
    expect(html()).toBe('<b>1</b>');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('renders a preloaded chunk without the fallback', async () => {
    const L = lazyRetry(async () => ({ default: Panel }));
    await L.preload();
    expect(renderToStaticMarkup(<Loading fallback="tải"><L n={2} /></Loading>)).toBe('<b>2</b>');
  });

  it('keeps throwing a failed load without loading again until retryFailedLoads()', async () => {
    const load = vi.fn<() => Promise<{ default: typeof Panel }>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ default: Panel });
    const L = lazyRetry(load);
    const html = () => renderToStaticMarkup(<L n={3} />);
    expect(html()).toBe('');
    await tick();
    expect(html).toThrow('offline');
    expect(html).toThrow('offline');
    expect(load).toHaveBeenCalledTimes(1);
    retryFailedLoads();
    expect(html()).toBe('');
    await tick();
    expect(html()).toBe('<b>3</b>');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a failed preload does not reject and the next render loads again', async () => {
    const load = vi.fn<() => Promise<{ default: typeof Panel }>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ default: Panel });
    const L = lazyRetry(load);
    await L.preload();
    expect(renderToStaticMarkup(<L n={4} />)).toBe('');
    await tick();
    expect(renderToStaticMarkup(<L n={4} />)).toBe('<b>4</b>');
  });
});

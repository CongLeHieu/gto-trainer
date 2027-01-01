// The solved flops of public/flops, loaded for the bot game and for "Tra cứu → Sau flop".
import { FLOP_SET_ID } from '../lib/play/flopSetId';
import { lru } from '../lib/lru';
import { fetchGridJson, PreflopGridFileError } from '../lib/preflopService';

const flopUrl = (name: string) => `${import.meta.env.BASE_URL}flops/${FLOP_SET_ID}/${name}.json`;
/** The last ones only: a file takes about 100 KB, a long session asks for hundreds (B-119). */
const files = lru<string, Promise<unknown>>(24);
/** A flop file; a failed load is tried again by the next call. */
export function loadFlop(name: string): Promise<unknown> {
  const kept = files.get(name);
  if (kept) return kept;
  // one more try: a hand in play must not end for a single lost request
  const p = fetchGridJson(flopUrl(name)).catch((e) => { if (e instanceof PreflopGridFileError) throw e; return fetchGridJson(flopUrl(name)); })
    .catch((e) => { files.delete(name); throw new Error(e instanceof PreflopGridFileError ? 'Trang đã có bản mới: hãy tải lại trang' : 'Không tải được flop: kiểm tra mạng'); });
  files.set(name, p);
  return p;
}
/** Forgets what was loaded: a damaged file must not come back. */
export const dropFlops = () => files.clear();

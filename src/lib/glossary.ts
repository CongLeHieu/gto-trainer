// B-66 glossary "Thuật ngữ": plain Vietnamese definitions of the jargon the app uses (docs/specs/B-66.md §1). Pure data,
// loaded lazily with the Glossary dialog chunk; the definitions are binding (meaning reviewed by the poker-critic).

export const GLOSSARY_GROUPS = ['Chấm điểm drill', 'EV và ICM', 'Solver và mô hình', 'Bàn và stack'] as const;
export type GlossaryGroup = (typeof GLOSSARY_GROUPS)[number];

export type GlossaryId =
  | 'accuracy' | 'grades' | 'ev-loss' | 'hard-hand' | 'mixed'
  | 'ev' | 'chipev' | 'icm' | 'malmuth-harville' | 'fgs' | 'bubble' | 'bubble-factor' | 'risk-premium' | 'bb-equiv' | 'pool' | 'pko' | 'cover'
  | 'nash' | 'exploitability' | 'converge' | 'node' | 'push-fold' | 'p-fold-to'
  | 'range' | 'equity' | 'effective-stack' | 'bb-ante';

export interface GlossaryEntry { id: GlossaryId; term: string; aliases: string[]; group: GlossaryGroup; def: string }

const [DRILL, EV, MODEL, TABLE] = GLOSSARY_GROUPS;
const e = (id: GlossaryId, term: string, group: GlossaryGroup, aliases: string[], def: string): GlossaryEntry => ({ id, term, aliases, group, def });

/** In group order (GLOSSARY_GROUPS), then reading order within a group. */
export const GLOSSARY: readonly GlossaryEntry[] = [
  e('accuracy', 'Accuracy', DRILL, ['độ chính xác', 'điểm'],
    'Điểm 0–100 của một nhóm quyết định trong drill: 100 × (1 − EV mất ÷ EV đặt cược). Sai ở tay rõ ràng bị trừ nhiều, sai ở tay sát ngưỡng gần như không bị trừ.'),
  e('grades', 'Best / Correct (bậc chấm)', DRILL, ['Best', 'Correct', 'Inaccuracy', 'Mistake', 'Blunder', 'chấm điểm'],
    'Mỗi quyết định được chấm theo EV mất: Best = đúng hành động EV cao nhất; Correct = mất dưới 0.05bb hoặc tay hỗn hợp; Inaccuracy dưới 0.3bb; Mistake dưới 1bb; còn lại Blunder. % Best/Correct là tỉ lệ quyết định đạt Best hoặc Correct.'),
  e('ev-loss', 'EV mất', DRILL, ['EV loss', 'mất EV'],
    'Số bb bạn bỏ lỡ so với hành động tốt nhất của lời giải trong chính tình huống đó (ICM: phần quỹ thưởng, quy ra bb). 0 nghĩa là bạn đã chọn hành động tốt nhất.'),
  e('hard-hand', 'Tay khó (biên range)', DRILL, ['tay sát ngưỡng', 'borderline'],
    'Tay nằm sát ranh giới giữa chơi và fold, nơi EV hai lựa chọn gần bằng nhau. Sai ở đây mất ít EV nhưng là chỗ dễ sai nhất.'),
  e('mixed', 'Tay hỗn hợp, RNG', DRILL, ['mixed', 'tần suất', 'random'],
    'Tay mà lời giải chơi theo tần suất (ví dụ shove 60%, fold 40%) vì EV hai lựa chọn gần bằng nhau. Chế độ RNG cho bạn một số ngẫu nhiên để làm đúng theo tần suất đó.'),

  e('ev', 'EV', EV, ['giá trị kỳ vọng', 'expected value'],
    'Giá trị kỳ vọng: lời hoặc lỗ trung bình nếu bạn lặp lại cùng một quyết định rất nhiều lần.'),
  e('chipev', 'chipEV', EV, ['chip EV'],
    'EV tính bằng chip (bb), coi mọi chip có giá trị như nhau. Hợp với đầu giải; gần tiền và ở bàn cuối nên xem ICM.'),
  e('icm', 'ICM', EV, ['Independent Chip Model', '$EV', 'tiền thưởng'],
    'Mô hình quy stack chip ra phần tiền thưởng kỳ vọng theo bảng trả thưởng. Trong giải, chip thua mất đáng giá hơn chip thắng thêm, nhất là gần bubble.'),
  e('malmuth-harville', 'Malmuth–Harville', EV, ['Malmuth-Harville', 'Harville'],
    'Cách tính ICM phổ biến nhất: xác suất về nhất bằng stack chia tổng chip, các hạng sau tính lần lượt theo cùng quy tắc. Mô hình này không tính kỹ năng, vị trí hay blind tăng.'),
  e('fgs', 'FGS', EV, ['Future Game Simulation'],
    'Future Game Simulation: mô phỏng thêm vài ván tới (blind, vị trí) rồi mới tính ICM, nên sát thực tế hơn Malmuth–Harville. App này chưa dùng FGS.'),
  e('bubble', 'Bubble', EV, ['vào tiền', 'ITM'],
    'Giai đoạn ngay trước khi vào tiền: người bị loại tiếp theo không nhận gì, nên áp lực ICM lớn nhất.'),
  e('bubble-factor', 'Bubble factor', EV, ['BF'],
    'Tỉ lệ giữa tiền thưởng kỳ vọng mất khi thua một all-in và phần được khi thắng nó. Bubble factor 1.5 nghĩa là thua đau gấp 1,5 lần thắng, nên cần equity cao hơn để call.'),
  e('risk-premium', 'Risk premium', EV, ['phần bù rủi ro'],
    'Phần equity cần thêm trên 50% để call có lời theo ICM (all-in 2 người, không tính dead money). Ví dụ bubble factor 1.5 → cần 60% equity, tức risk premium 10%.'),
  e('bb-equiv', 'bb tương đương', EV, ['≈ bb', 'bb equivalent'],
    'Kết quả ICM (tiền thưởng) quy ngược ra bb để so được với chipEV. Drill quy theo giá trị một chip của chính bạn, Study và Push/Fold theo giá trị chip trung bình của bàn.'),
  e('pool', '% pool', EV, ['prize pool', 'quỹ thưởng', 'buy-in'],
    'Phần trăm của tổng quỹ thưởng (prize pool = số entry × buy-in, bỏ qua phí). Giải PKO / KO không tính phần bounty.'),
  e('pko', 'PKO, bounty', EV, ['progressive knockout', 'KO', 'knockout'],
    'Progressive knockout: mỗi người mang một bounty. Loại một người, bạn nhận ngay một phần bounty của họ bằng tiền (thường một nửa), phần còn lại cộng vào bounty trên đầu bạn.'),
  e('cover', 'Cover', EV, [],
    'Bạn cover một người khi stack của bạn lớn hơn hoặc bằng stack của họ: thắng all-in là loại được họ, và nhận bounty trong giải KO / PKO.'),

  e('nash', 'Nash, lời giải', MODEL, ['cân bằng', 'equilibrium', 'solver', 'GTO'],
    'Chiến lược mà không ai lời thêm được bằng cách tự đổi cách chơi của mình. Trong app đây là cân bằng của mô hình đơn giản hoá (ví dụ push/fold, tối đa một người call), không phải của poker đầy đủ.'),
  e('exploitability', 'Exploitability', MODEL, ['khai thác'],
    'Số bb mà một đối thủ biết hết chiến lược có thể lời thêm khi khai thác nó. Càng gần 0, lời giải càng gần cân bằng của mô hình đang dùng.'),
  e('converge', 'Hội tụ', MODEL, ['converge', 'vòng lặp', 'CFR'],
    'Solver lặp nhiều vòng và hội tụ khi exploitability xuống dưới mục tiêu. Chưa hội tụ thì lời giải kém chính xác hơn.'),
  e('node', 'Node', MODEL, ['điểm quyết định', 'cây trò chơi'],
    'Một điểm quyết định trong cây trò chơi: ai hành động, sau chuỗi hành động nào (ví dụ BB gặp shove của BTN).'),
  e('push-fold', 'Push/fold', MODEL, ['shove', 'all-in', 'jam'],
    'Cách chơi stack ngắn chỉ có shove hoặc fold, không min-raise hay limp. Hợp lý khi stack khoảng 20bb trở xuống.'),
  e('p-fold-to', 'P(được fold tới)', MODEL, ['fold tới', 'open shove'],
    'Xác suất mọi người hành động trước bạn đều fold, theo lời giải, tức là tình huống open shove của bạn xảy ra thường đến mức nào.'),

  e('range', 'Range', TABLE, ['lưới 13×13', 'dải bài'],
    'Tập hợp các tay bạn (hoặc đối thủ) chơi theo một cách trong một tình huống, vẽ trên lưới 13×13 (169 loại tay).'),
  e('equity', 'Equity', TABLE, ['tỉ lệ thắng'],
    'Phần pot bạn thắng trung bình nếu chia bài đến hết mà không ai cược thêm.'),
  e('effective-stack', 'Stack hiệu dụng', TABLE, ['effective stack'],
    'Stack nhỏ hơn giữa bạn và đối thủ: số chip tối đa hai người có thể thắng hoặc thua của nhau trong ván.'),
  e('bb-ante', 'BB ante', TABLE, ['ante', 'big blind ante'],
    'Người ở BB trả ante thay cả bàn (thường 1bb). Pot lớn hơn nên đáng tranh hơn, và range open / shove rộng hơn.'),
];

const BY_ID = new Map(GLOSSARY.map((x) => [x.id, x]));

export function glossaryEntry(id: GlossaryId): GlossaryEntry {
  return BY_ID.get(id)!;
}

/** Lower case, without Vietnamese diacritics (NFD + combining marks stripped, đ → d). */
export const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

const HAY = new Map(GLOSSARY.map((x) => [x.id, fold([x.term, ...x.aliases, x.def].join(' | ')).replace(/\s+/g, ' ')]));

/** Entries whose term, aliases or definition contain `q` (diacritics-, case- and spacing-insensitive); all for ''. */
export function searchGlossary(q: string): GlossaryEntry[] {
  const k = fold(q).trim().replace(/\s+/g, ' ');
  return GLOSSARY.filter((x) => HAY.get(x.id)!.includes(k));
}

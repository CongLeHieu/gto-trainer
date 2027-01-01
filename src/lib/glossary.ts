// B-66 glossary "Thuật ngữ": plain Vietnamese definitions of the jargon the app uses (docs/specs/B-66.md §1). Pure data,
// loaded lazily with the Glossary dialog chunk; the definitions are binding (meaning reviewed by the poker-critic).

export const GLOSSARY_GROUPS = ['Chấm điểm drill', 'EV và ICM', 'Solver và mô hình', 'Bàn và stack', 'Lối chơi'] as const;
export type GlossaryGroup = (typeof GLOSSARY_GROUPS)[number];

export type GlossaryId =
  | 'accuracy' | 'grades' | 'ev-loss' | 'hard-hand' | 'mixed'
  | 'ev' | 'chipev' | 'icm' | 'malmuth-harville' | 'fgs' | 'bubble' | 'bubble-factor' | 'risk-premium' | 'bb-equiv' | 'pool' | 'pko' | 'cover'
  | 'nash' | 'exploitability' | 'converge' | 'node' | 'push-fold' | 'p-fold-to'
  | 'range' | 'equity' | 'effective-stack' | 'bb-ante'
  | 'limp' | 'three-bet' | 'flat' | 'squeeze' | 'c-bet' | 'donk-bet' | 'float' | 'spr' | 'pot-odds';

export interface GlossaryEntry { id: GlossaryId; term: string; aliases: string[]; group: GlossaryGroup; def: string }

const [DRILL, EV, MODEL, TABLE, PLAY] = GLOSSARY_GROUPS;
const e = (id: GlossaryId, term: string, group: GlossaryGroup, aliases: string[], def: string): GlossaryEntry => ({ id, term, aliases, group, def });

/** In group order (GLOSSARY_GROUPS), then reading order within a group. */
export const GLOSSARY: readonly GlossaryEntry[] = [
  e('accuracy', 'Accuracy', DRILL, ['độ chính xác', 'điểm'],
    'Điểm 0–100 của một nhóm quyết định trong drill: 100 × (1 − tổng EV mất ÷ tổng EV có thể mất), với EV có thể mất của một tay là chênh EV giữa hai lựa chọn. Sai ở tay rõ ràng bị trừ nhiều, tay sát ngưỡng gần như không tính.'),
  e('grades', 'Chuẩn / Ổn (bậc chấm)', DRILL, ['Hơi lệch', 'Sai', 'Sai nặng', 'Best', 'Correct', 'Inaccuracy', 'Mistake', 'Blunder', 'chấm điểm'],
    'Chấm theo EV mất: Chuẩn (Best) = hành động EV cao nhất; Ổn (Correct) = mất dưới 0.05bb, hoặc lời giải chọn hành động đó ≥ 25% số lần và mất dưới 0.3bb; Hơi lệch (Inaccuracy) dưới 0.3bb; Sai (Mistake) dưới 1bb; còn lại Sai nặng (Blunder). Hết giờ: ít nhất Hơi lệch.'),
  e('ev-loss', 'EV mất', DRILL, ['EV loss', 'mất EV'],
    'Số bb bạn bỏ lỡ so với hành động tốt nhất của lời giải trong chính tình huống đó (ICM: tiền thưởng mất, quy ra bb theo giá trị chip của bạn). 0 nghĩa là bạn đã chọn hành động tốt nhất.'),
  e('hard-hand', 'Tay khó (biên range)', DRILL, ['tay sát ngưỡng', 'borderline'],
    'Tay nằm sát ranh giới giữa chơi và fold, nơi EV hai lựa chọn gần bằng nhau. Sai ở đây mất ít EV nhưng là chỗ dễ sai nhất.'),
  e('mixed', 'Tay hỗn hợp, RNG', DRILL, ['mixed', 'tần suất', 'random'],
    'Tay mà lời giải chơi theo tần suất (ví dụ shove 60%, fold 40%) vì EV hai lựa chọn gần bằng nhau; trong push/fold loại tay này hiếm và chênh EV rất nhỏ. Chế độ RNG cho bạn một số ngẫu nhiên 0–99 để làm theo tần suất đó, điểm vẫn chấm theo EV mất.'),

  e('ev', 'EV', EV, ['giá trị kỳ vọng', 'expected value'],
    'Giá trị kỳ vọng: lời hoặc lỗ trung bình nếu bạn lặp lại cùng một quyết định rất nhiều lần.'),
  e('chipev', 'chipEV', EV, ['chip EV'],
    'EV tính bằng chip (bb), coi mọi chip có giá trị như nhau. Hợp với đầu giải; gần tiền và ở bàn cuối nên xem ICM.'),
  e('icm', 'ICM', EV, ['Independent Chip Model', '$EV', 'tiền thưởng'],
    'Mô hình quy stack chip ra phần tiền thưởng kỳ vọng theo bảng trả thưởng. Trong giải, chip thua mất đáng giá hơn chip thắng thêm, nhất là gần bubble.'),
  e('malmuth-harville', 'Malmuth–Harville', EV, ['Malmuth-Harville', 'Harville'],
    'Cách tính ICM phổ biến nhất: xác suất về nhất bằng stack chia tổng chip, các hạng sau tính lần lượt theo cùng quy tắc. Không tính kỹ năng, vị trí hay blind tăng, nên hơi đánh giá cao stack ngắn và đánh giá thấp stack lớn.'),
  e('fgs', 'FGS', EV, ['Future Game Simulation'],
    'Future Game Simulation: cho bàn chơi thêm vài ván (blind, vị trí) rồi mới tính ICM, nên thấy được ai sắp phải trả blind trong các ván đó. Có ở Tra cứu → Lời giải (push/fold) và Bảng push/fold, mục Mô hình EV = ICM.'),
  e('bubble', 'Bubble', EV, ['vào tiền', 'ITM'],
    'Giai đoạn ngay trước khi vào tiền: người bị loại tiếp theo không nhận gì, nên áp lực ICM rất lớn, nhất là với stack trung bình. Bubble bàn cuối và bàn cuối cũng có áp lực ICM lớn vì tiền thưởng giữa các hạng chênh nhiều.'),
  e('bubble-factor', 'Bubble factor', EV, ['BF'],
    'Tiền thưởng kỳ vọng mất khi thua một all-in chia cho phần được khi thắng nó (all-in cho stack nhỏ hơn giữa hai người). Bubble factor 1.5 nghĩa là thua đau gấp 1.5 lần thắng, nên cần equity cao hơn để call.'),
  e('risk-premium', 'Risk premium', EV, ['phần bù rủi ro'],
    'Phần equity cần thêm trên 50% để call hoà vốn theo ICM (all-in 2 người, không tính dead money). Ví dụ bubble factor 1.5 → cần 60% equity, tức risk premium 10%.'),
  e('bb-equiv', 'bb tương đương', EV, ['≈ bb', 'bb equivalent'],
    'Kết quả ICM (tiền thưởng) quy ngược ra bb để so được với chipEV. Drill quy theo giá trị một chip của chính bạn; Lời giải ghi cả hai (chip TB bàn, chip hero); Bảng push/fold và exploitability theo chip trung bình của bàn.'),
  e('pool', '% pool', EV, ['prize pool', 'quỹ thưởng', 'buy-in'],
    'Phần trăm của tổng quỹ thưởng (prize pool = số entry × buy-in, bỏ qua phí). Giải PKO / KO không tính phần bounty.'),
  e('pko', 'PKO, bounty', EV, ['progressive knockout', 'KO', 'knockout'],
    'Progressive knockout: mỗi người mang một bounty. Loại một người, bạn nhận ngay một phần bounty của họ bằng tiền (thường một nửa), phần còn lại cộng vào bounty trên đầu bạn; app không cộng thêm phần này, vì nó đã nằm trong giá trị của số chip còn lại.'),
  e('cover', 'Cover', EV, [],
    'Bạn cover một người khi stack của bạn lớn hơn hoặc bằng stack của họ: thắng all-in là loại được họ, và nhận bounty trong giải KO / PKO.'),

  e('nash', 'Nash, lời giải', MODEL, ['cân bằng', 'equilibrium', 'solver', 'GTO'],
    'Chiến lược mà không ai lời thêm được bằng cách tự đổi cách chơi của mình. Trong app đây là cân bằng của mô hình đơn giản hoá (ví dụ push/fold, tối đa một người call khi stack từ khoảng 6bb), không phải của poker đầy đủ.'),
  e('exploitability', 'Exploitability', MODEL, ['khai thác'],
    'Tổng số bb mà mọi người chơi có thể lời thêm nếu mỗi người đổi sang cách chơi tốt nhất chống lại lời giải (app tính mỗi lần được fold tới người mở). Càng gần 0, lời giải càng gần cân bằng của mô hình đang dùng.'),
  e('converge', 'Hội tụ', MODEL, ['converge', 'vòng lặp', 'CFR'],
    'Solver lặp nhiều vòng và hội tụ khi exploitability xuống dưới mục tiêu. Chưa hội tụ thì lời giải kém chính xác hơn.'),
  e('node', 'Node', MODEL, ['điểm quyết định', 'cây trò chơi'],
    'Một điểm quyết định trong cây trò chơi: ai hành động, sau chuỗi hành động nào (ví dụ BB gặp shove của BTN).'),
  e('push-fold', 'Push/fold', MODEL, ['shove', 'all-in', 'jam'],
    'Cách chơi stack ngắn chỉ có shove hoặc fold, không min-raise hay limp. Gần chuẩn ở khoảng 10–12bb trở xuống; 12–20bb người chơi giỏi thường min-raise ở vị trí đầu, app vẫn dùng push/fold tới 20bb như mô hình đơn giản hoá.'),
  e('p-fold-to', 'P(được fold tới)', MODEL, ['fold tới', 'open shove'],
    'Xác suất mọi người hành động trước bạn đều fold, theo lời giải: tình huống open shove của bạn xảy ra thường đến mức nào (dòng BB: xác suất cả bàn fold, BB thắng blind).'),

  e('range', 'Range', TABLE, ['lưới 13×13', 'dải bài'],
    'Tập hợp các tay bạn (hoặc đối thủ) chơi theo một cách trong một tình huống, vẽ trên lưới 13×13 (169 loại tay).'),
  e('equity', 'Equity', TABLE, ['tỉ lệ thắng'],
    'Phần pot bạn thắng trung bình nếu chia bài đến hết mà không ai cược thêm.'),
  e('effective-stack', 'Stack hiệu dụng', TABLE, ['effective stack'],
    'Stack nhỏ hơn giữa bạn và đối thủ: số chip tối đa hai người có thể thắng hoặc thua của nhau trong ván.'),
  e('bb-ante', 'BB ante', TABLE, ['ante', 'big blind ante'],
    'Người ở BB trả ante thay cả bàn (thường 1bb). Pot lớn hơn nên đáng tranh hơn, và range open / shove rộng hơn.'),

  e('limp', 'Limp', PLAY, ['open limp', 'complete'],
    'Vào pot bằng cách chỉ call 1bb thay vì raise. Trong giải, SB limp nhiều khi mọi người đã fold; ở các vị trí khác thường nên raise hoặc fold.'),
  e('three-bet', '3-bet, 4-bet', PLAY, ['3bet', '4bet', 're-raise'],
    'Raise lại một người đã open (blind tính là lần cược thứ nhất, open là thứ hai); người open raise lại lần nữa là 4-bet. Ở stack ngắn, 3-bet thường là all-in.'),
  e('flat', 'Flat', PLAY, ['flat call', 'cold call', 'call open'],
    'Chỉ call một cú raise thay vì raise lại, để vào flop. Call bằng tay rất mạnh để đối thủ không biết gọi là slow-play.'),
  e('squeeze', 'Squeeze', PLAY, [],
    '3-bet khi trước bạn đã có một người open và ít nhất một người call. Pot lớn hơn và người call thường không quá mạnh, nên có thể ăn ngay trước flop.'),
  e('c-bet', 'C-bet', PLAY, ['continuation bet', 'cbet'],
    'Người raise trước flop bet tiếp ở flop. Bet lần nữa ở turn hay gọi là double barrel.'),
  e('donk-bet', 'Donk bet', PLAY, ['donk', 'lead'],
    'Người không có vị trí bet trước vào người đã raise ở vòng trước, thay vì check cho họ bet. Lời giải ít dùng, chủ yếu ở các board hợp với range của người call.'),
  e('float', 'Float', PLAY, ['call nhẹ'],
    'Call một cú bet bằng tay yếu, với ý định cướp pot ở vòng sau khi đối thủ tỏ ra yếu.'),
  e('spr', 'SPR', PLAY, ['stack-to-pot ratio'],
    'Stack hiệu dụng còn lại chia cho pot, thường tính ở flop. SPR thấp (khoảng 3 trở xuống) thì top pair thường đủ để all-in; SPR cao thì cần tay mạnh hơn.'),
  e('pot-odds', 'Pot odds', PLAY, ['giá call'],
    'Số chip phải call chia cho pot sau khi call. Ví dụ pot 9bb (đã tính cú bet), cần call 3bb: 3 ÷ 12 = 25%, equity từ 25% là call hoà vốn (chưa tính ICM và các vòng sau).'),
];

const BY_ID = new Map(GLOSSARY.map((x) => [x.id, x]));

export function glossaryEntry(id: GlossaryId): GlossaryEntry {
  return BY_ID.get(id)!;
}

/** Lower case, without Vietnamese diacritics (NFD + combining marks stripped, đ → d). */
export const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

/** Search form: folded, with dashes, slashes and similar punctuation read as spaces ("push fold" finds "push/fold"). */
const norm = (s: string) => fold(s).replace(/[-‐–—/_,;:()]+/g, ' ').replace(/\s+/g, ' ').trim();

const HAY = new Map(GLOSSARY.map((x) => [x.id, norm([x.term, ...x.aliases, x.def].join(' | '))]));

/** Entries whose term, aliases or definition contain `q` (diacritics-, case-, spacing- and punctuation-insensitive); all for ''. */
export function searchGlossary(q: string): GlossaryEntry[] {
  const k = norm(q);
  return GLOSSARY.filter((x) => HAY.get(x.id)!.includes(k));
}

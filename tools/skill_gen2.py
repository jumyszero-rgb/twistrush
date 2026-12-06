# 2026-12-06 固有スキル（1人ずつ専用）で技を組みなおす。本人「固有、メイン、サブをうまく掛け合わせて」「数字まで同じってのないよね？強い・弱いは致し方ない」
#   必殺技＝タイプの基本効果＋固有スキル＋タイプサブ1＋汎用サブ1／奥義＝＋タイプサブ2＋汎用サブ2（N は奥義なし、R は小さめ）
#   数字はグレードで範囲の中の位置が決まる（必殺技は下半分、奥義は全部）。キャラごとに「得意」をつけて少しずらす
#   固有スキルの中身は Notion「固有スキル 全キャラ案（2026-12-06）」。第1段で作れるものだけ U に書く（書いていないキャラは今の技のまま）
import json, re, sys, hashlib
F = sys.argv[1] if len(sys.argv) > 1 else 'index.html'
C = {c['id']: c for c in json.load(open('tools/skill_chars.json'))}
POS = {'N': 0, 'R': .25, 'SR': .5, 'MR': .75, 'LR': 1}
def H(s, k=0): return int(hashlib.md5((s + str(k)).encode()).hexdigest(), 16)
TILT = ['uq', 'sub', 'long', 'burst', 'even']          # 得意：固有が強い／サブが強い／長く効く／短く強い／平均

class V:
    def __init__(s, g, kind, tilt, part):
        t = POS[g]; a = t * .5 if kind == 'sp' else (.25 if g == 'R' else t)
        sh = {'uq': (.18, -.08, 0), 'sub': (-.08, .15, 0), 'long': (-.05, -.05, .3), 'burst': (.12, .05, -.25), 'even': (0, 0, 0)}[tilt]
        s.a = min(1, max(0, a + (sh[0] if part == 'uq' else sh[1]))); s.tm = 1 + sh[2]
    def __call__(s, lo, hi, step=1):
        x = lo + (hi - lo) * s.a
        return int(round(x / step) * step)
    def sec(s, lo, hi): return max(1, int(round((lo + (hi - lo) * s.a) * s.tm)))

# ---- 固有スキル（第1段）。v=数字、v.sec=秒
U = {
 'titan': lambda v: [['heal', v(5, 30)], ['chg', v(3, 8)]],
 'windy': lambda v: [['dispel', v(1, 3)], ['tempest', v(20, 50, 5)]],
 'ciel': lambda v: [['attrn', 'water', round(.1 + .1 * v.a, 2)], ['heal', v(8, 35)]],
 'nefer': lambda v: [['erew', v(2, 6)], ['buf2', 'def', v.sec(5, 10), v(120, 150, 5)]],
 'joker': lambda v: [['steal', v(1, 3)]],
 'rinpan': lambda v: [['echo', 3, v(40, 60, 5)]],
 'z_a1_02': lambda v: [['nodot', v.sec(4, 8)], ['dmg', v(5, 12)]],
 'z_a1_05': lambda v: [['parry', v(1, 3)]],
 'z_a1_06': lambda v: [['lucky', v(15, 35, 5)]],
 'z_a1_08': lambda v: [['halfnext', 1]],
 'z_a1_09': lambda v: [['focus', v(5, 20)], ['eslow', v(20, 40, 5), v.sec(5, 9)]],
 'z_a1_10': lambda v: [['rows', 2], ['buf2', 'atk', v.sec(5, 9), v(110, 130, 5)]],
 'z_a2_01': lambda v: [['usestk', v(5, 12), 5]],
 'z_a2_02': lambda v: [['ifally', 'mocha', 1.5]],
 'z_a2_03': lambda v: [['guard', v(40, 70, 5), v.sec(5, 9)], ['chgself', -100, v.sec(5, 9)]],
 'z_a2_07': lambda v: [['buf2', 'atk', v.sec(5, 9), v(110, 130, 5)], ['heal', v(5, 10)]],
 'z_a2_08': lambda v: [['chgx', v(20, 60, 5), v.sec(5, 10)]],
 'z_a2_09': lambda v: [['buf2', 'spd', v.sec(3, 5), v(140, 200, 10)], ['critup', v(40, 80, 5), v(200, 260, 10), v.sec(3, 5)]],
 'z_a2_10': lambda v: [['gamble', 20]],
 'z_a3_02': lambda v: [['dmg', v(5, 12)], ['edeb', 'atk', v.sec(5, 9), v(10, 30, 5)]],
 'z_a3_03': lambda v: [['evo', [['edeb', 'atk', v.sec(5, 9), v(10, 25, 5)]], [['seal', 1]]]],
 'z_a3_07': lambda v: [['heal', v(5, 20)], ['eslow', v(20, 40, 5), v.sec(5, 9)]],
 'z_a3_09': lambda v: [['heal', v(5, 20)], ['shock', v(1, 2)]],
 'z_a3_10': lambda v: [['late', 45, 2], ['dmg', v(5, 15)]],
 'z_a4_01': lambda v: [['chgself', v(60, 120, 10), v.sec(6, 10)]],
 'z_a4_02': lambda v: [['heal', v(5, 20)], ['erew', v(2, 5)]],
 'z_a4_06': lambda v: [['debn', v(10, 20, 5)], ['dmg', v(5, 15)]],
 'z_a4_07': lambda v: [['edeb', 'atk', v.sec(5, 9), v(10, 25, 5)], ['dot', 1, v.sec(4, 7), '延焼']],
 'z_a4_08': lambda v: [['critup', v(30, 60, 5), v(200, 250, 10), v.sec(4, 7)]],
 'z_a5_02': lambda v: [['heal', v(5, 20)], ['dmg', v(4, 10)], ['buf2', 'atk', v.sec(4, 8), v(110, 125, 5)]],
 'z_a5_03': lambda v: [['echg', v(2, 6)]],
 'z_a5_05': lambda v: [['ready', 'top']],
 'z_a5_06': lambda v: [['nobuf', v.sec(6, 14)]],
 'z_a5_07': lambda v: [['guard', v(15, 30, 5), v.sec(6, 10)], ['regen', v(10, 30, 5), v.sec(8, 12)]],
 'z_a5_10': lambda v: [['pinch', 50, 1.5], ['buf2', 'atk', v.sec(5, 9), v(120, 160, 5)]],
 'z_a6_01': lambda v: [['immune', v.sec(6, 14)]],
 'z_a6_02': lambda v: [['cleanse', v(30, 60, 10)], ['buf2', 'atk', v.sec(5, 9), v(110, 135, 5)]],
 'z_a6_04': lambda v: [['evo', [['buf2', 'def', v.sec(5, 9), v(120, 150, 5)]], [['reflect', 50, v.sec(6, 10)]]]],
 'z_a6_06': lambda v: [['spddmg', v(5, 15)]],
 'z_a6_07': lambda v: [['balloon', 1]],
 'z_a6_09': lambda v: [['rvar', 60, 200], ['heal', v(8, 25)]],
 'z_a6_10': lambda v: [['buf2', 'atk', v.sec(5, 9), v(110, 135, 5)], ['chg', v(3, 6)]],
 'z_a7_04': lambda v: [['balloon', v(2, 4)]],
 'z_a7_05': lambda v: [['buf2', 'spd', v.sec(6, 10), v(110, 130, 5)], ['evade', 100 - v(15, 35, 5), v.sec(6, 10)]],
 'z_a7_10': lambda v: [['hitbuf', 'spd', v(5, 15), v.sec(8, 14)]],
 'z_a8_01': lambda v: [['buf2', 'spd', v.sec(5, 9), v(140, 190, 10)], ['buf', 'atk', v.sec(5, 9), 85]],
 'z_a8_02': lambda v: [['evade', 20, v.sec(2, 4)]],
 'z_a8_03': lambda v: [['tempest', v(20, 40, 5)], ['edeb', 'atk', v.sec(5, 9), v(10, 30, 5)]],
 'z_a8_04': lambda v: [['guard', 50, v.sec(4, 8)]],
 'z_a8_08': lambda v: [['heal', v(5, 20)], ['immune', v.sec(3, 6)]],
 'z_a8_09': lambda v: [['eslow', v(35, 55, 5), v.sec(3, 6)], ['evade', 100 - v(15, 30, 5), v.sec(5, 9)]],
 'z_vol_04': lambda v: [['heal', v(5, 15)], ['thorn', 1, v.sec(6, 10), 'burn']],
 'z_vol_06': lambda v: [['regen', v(10, 30, 5), v.sec(8, 12)], ['cleanse', v(30, 60, 10)]],
 'z_vol_07': lambda v: [['immune', v.sec(5, 10)], ['buf2', 'def', v.sec(5, 10), v(115, 140, 5)]],
 'z_vol_08': lambda v: [['rows', 1], ['dot', v(1, 2), v.sec(5, 8), '延焼']],
 'z_sea_01': lambda v: [['heal', v(5, 15)], ['evade', 100 - v(15, 30, 5), v.sec(6, 10)]],
 'z_sea_02': lambda v: [['usestk', v(8, 15), 4], ['buf2', 'def', v.sec(5, 9), v(115, 140, 5)]],
 'z_sea_03': lambda v: [['thorn', v(1, 4), v.sec(6, 12), 'dmg']],
 'z_sea_06': lambda v: [['delay', 4], ['heal', v(15, 45)]],
 'z_sea_10': lambda v: [['regen', v(15, 40, 5), 8]],
 'z_pyr_01': lambda v: [['delay', 3], ['dmg', v(8, 25)]],
 'z_pyr_02': lambda v: [['regen', v(10, 25, 5), v.sec(14, 20)]],
 'z_pyr_04': lambda v: [['erew', v(2, 5)], ['dmg', v(4, 10)]],
 'z_pyr_06': lambda v: [['lucky', v(30, 50, 5)], ['heal', v(5, 20)]],
 'z_pyr_08': lambda v: [['buf2', 'def', v.sec(12, 20), v(110, 125, 5)]],
 'z_pyr_09': lambda v: [['evo', [['evade', 100 - v(15, 30, 5), v.sec(5, 9)], ['tempest', v(20, 40, 5)]], [['evade', 100 - v(20, 35, 5), v.sec(6, 10)], ['tempest', v(25, 45, 5)], ['dot', v(1, 2), v.sec(6, 10), '砂嵐']]]],
 'z_pyr_10': lambda v: [['heal', v(5, 20)], ['dispel', 1]],
 'z_park_01': lambda v: [['pinch', 40, 1.6], ['buf2', 'spd', v.sec(5, 9), v(120, 160, 10)]],
 'z_park_04': lambda v: [['rects', 3, 2, v(1, 3)]],
 'z_park_06': lambda v: [['thorn', v(10, 25, 5), v.sec(6, 12), 'slow']],
 'z_park_08': lambda v: [['allup', v.sec(4, 8), v(105, 120, 5)], ['heal', v(3, 8)], ['dmg', v(3, 8)]],
 'z_park_09': lambda v: [['delay', 4], ['buf2', 'def', v.sec(6, 10), v(140, 190, 10)]],
 'z_park_10': lambda v: [['ifally', 'joker', 1.5]],
 'z_clk_02': lambda v: [['ramp', v(30, 60, 10)], ['heal', v(5, 20)]],
 'z_clk_08': lambda v: [['edebext', v(3, 8)]],
 'z_a9_01': lambda v: [['pinch', 40, 1.5], ['buf2', 'def', v.sec(5, 9), v(120, 150, 5)]],
 'z_a9_02': lambda v: [['attrn', 'light', round(.15 + .1 * v.a, 2)], ['buf2', 'atk', v.sec(5, 9), v(110, 130, 5)]],
 'z_a9_05': lambda v: [['cleanse', 100]],
 'z_a9_06': lambda v: [['late', 40, 1.8], ['buf2', 'def', v.sec(6, 10), v(120, 150, 5)]],
 'z_a9_07': lambda v: [['dmg', v(4, 10)], ['edeb', 'def', v.sec(5, 9), v(10, 30, 5)]],
 'z_a9_10': lambda v: [['evade', 100 - v(20, 40, 5), v.sec(6, 10)], ['heal', v(5, 15)]],
 'x_g01': lambda v: [['dot', v(1, 2), v.sec(5, 8), '延焼'], ['eslow', v(20, 35, 5), v.sec(5, 8)], ['shock', 1]],
 'x_g02': lambda v: [['buf2', 'def', v.sec(6, 10), v(120, 150, 5)], ['hitheal', v(2, 5), v.sec(6, 10)]],
 'x_g04': lambda v: [['dot', v(1, 3), v.sec(6, 10), '延焼']],
 'x_g05': lambda v: [['critup', v(40, 70, 5), v(220, 280, 10), v.sec(5, 9)], ['pinch', 40, 1.4]],
 'x_g06': lambda v: [['reflect', v(30, 70, 5), v.sec(5, 9)], ['hitheal', v(2, 4), v.sec(5, 9)]],
 'x_g07': lambda v: [['delay', 4], ['dmg', v(12, 35)]],
 'x_g08': lambda v: [['heal', v(8, 25)], ['stop', v(1, 2)]],
 'x_g09': lambda v: [['cols', 1], ['pierce', v(60, 100, 10), v.sec(4, 7)]],
 'x_g10': lambda v: [['ifally', 'x_g11|x_g12', 1.5], ['regen', v(15, 40, 5), v.sec(8, 12)]],
 'x_g11': lambda v: [['ifally', 'x_g10|x_g12', 1.4], ['buf2', 'spd', v.sec(5, 9), v(110, 130, 5)], ['heal', v(3, 8)]],
 'x_g15': lambda v: [['bflip', 9]],
 'x_g16': lambda v: [['heal', v(8, 25)], ['cleanse', 50]],
 'x_g18': lambda v: [['evo', [['pierce', 100, v.sec(3, 6)], ['dmg', v(10, 25)]], [['pierce', 100, v.sec(4, 7)], ['dmg', v(12, 28)], ['dot', v(2, 3), v.sec(6, 9), '延焼']]]],
 'x_g20': lambda v: [['bufn', v(15, 30, 5)], ['dmg', v(10, 25)]],
 'x_g23': lambda v: [['pinch', 40, 1.6], ['dmg', v(10, 25)]],
 'x_g24': lambda v: [['flip', v(115, 130, 5), v.sec(8, 14)]],
 'x_g25': lambda v: [['guard', v(40, 70, 5), v.sec(6, 10)], ['immune', v.sec(6, 10)]],
 'x_g28': lambda v: [['heal', v(5, 15)], ['chgself', v(50, 100, 10), v.sec(5, 8)]],
 'x_g29': lambda v: [['nodot', v.sec(8, 14)]],
 'x_g30': lambda v: [['mslow', v(20, 40, 5), v.sec(5, 9)], ['heal', v(3, 10)]],
 'x_g31': lambda v: [['cols', 1], ['buf2', 'spd', v.sec(5, 9), v(110, 130, 5)]],
 'x_g34': lambda v: [['usestk', v(8, 15), 5], ['heal', v(5, 15)]],
 'x_g35': lambda v: [['buf2', 'def', v.sec(6, 10), v(140, 190, 10)], ['buf', 'spd', v.sec(6, 10), 80]],
 'x_g36': lambda v: [['heal', v(5, 15)], ['edeb', 'atk', v.sec(5, 9), v(10, 25, 5)]],
 'x_g37': lambda v: [['colorx']],
 'x_g38': lambda v: [['clr', 3], ['buf2', 'spd', v.sec(5, 9), v(110, 130, 5)]],
 'x_g40': lambda v: [['ready', 'rand']],
 'x_g43': lambda v: [['extend', v(3, 8)]],
 'x_g44': lambda v: [['bflip', 1]],
 'x_g45': lambda v: [['nodot', v.sec(3, 5)], ['heal', v(5, 15)]],
 'x_g46': lambda v: [['eslow', v(15, 35, 5), v.sec(5, 9)], ['buf2', 'spd', v.sec(5, 9), v(110, 130, 5)]],
 'x_g49': lambda v: [['cols', 1 + (H('x_g49') % 2)], ['shock', 1]],
 'x_g50': lambda v: [['stop', v(1, 3)], ['buf2', 'def', v.sec(5, 9), v(115, 140, 5)]],
 'x_g51': lambda v: [['heal', v(5, 20)], ['cleanse', 60]],
 'x_g52': lambda v: [['rows', 2], ['dmg', v(5, 15)]],
 'x_g53': lambda v: [['nohealE', v.sec(8, 14)]],
 'x_g56': lambda v: [['hitbuf', 'atk', v(5, 15), v.sec(8, 14)]],
 'x_g57': lambda v: [['rvar', 50, 200], ['dmg', v(8, 20)]],
 'x_g60': lambda v: [['delay', 5], ['steal', 9]],
 'x_g61': lambda v: [['mslow', v(20, 40, 5), v.sec(6, 10)], ['buf2', 'def', v.sec(6, 10), v(115, 140, 5)]],
 'x_g62': lambda v: [['late', 60, 1.8], ['buf2', 'atk', v.sec(5, 9), v(115, 145, 5)]],
 'x_g63': lambda v: [['cleanse', 50], ['evade', 100 - v(15, 30, 5), v.sec(6, 10)]],
 'x_g65': lambda v: [['buf2', 'def', v.sec(5, 9), v(115, 140, 5)], ['cleanse', 40]],
 'x_g67': lambda v: [['tempest', v(20, 40, 5)], ['evade', 100 - v(15, 30, 5), v.sec(6, 10)]],
 'x_g69': lambda v: [['focus', v(5, 15)], ['shock', 1]],
 'x_g70': lambda v: [['usestk', v(10, 20, 5), 6], ['buf2', 'atk', v.sec(5, 9), v(115, 140, 5)]],
 'x_g72': lambda v: [['dot', v(2, 4), v.sec(6, 10), '雷撃']],
 'x_g73': lambda v: [['late', 50, 1.7], ['buf2', 'spd', v.sec(5, 9), v(115, 145, 5)]],
 'x_g76': lambda v: [['evo', [['drain', v(8, 18), 50]], [['drain', v(10, 20), 100]]]],
 'x_g80': lambda v: [['dispel', 9], ['heal', v(10, 30)]],
 'x_g81': lambda v: [['eslow', v(20, 40, 5), v.sec(6, 10)], ['edeb', 'atk', v.sec(6, 10), v(15, 35, 5)]],
 'x_g83': lambda v: [['evade', 20, v.sec(3, 5)], ['thorn', 2, v.sec(5, 8), 'burn']],
 'x_g84': lambda v: [['chgx', v(80, 200, 10), v.sec(4, 7)], ['dmg', v(8, 20)]],
 'x_g85': lambda v: [['parry', 3], ['thorn', v(3, 8), v.sec(8, 12), 'dmg']],
 'x_g87': lambda v: [['heal', v(15, 45)], ['regen', v(15, 40, 5), v.sec(8, 12)]],
 'x_g88': lambda v: [['guard', v(30, 55, 5), v.sec(6, 10)], ['thorn', 1, v.sec(6, 10), 'shock']],
 'x_g89': lambda v: [['buf2', 'def', v.sec(6, 10), v(120, 160, 5)], ['healup', v(25, 60, 5), v.sec(6, 10)]],
 'x_g90': lambda v: [['hitheal', v(3, 7), v.sec(8, 14)]],
 'x_g91': lambda v: [['lowhp', v(8, 18)]],
 'x_g92': lambda v: [['stop', v(2, 3)], ['dmg', v(8, 20)]],
 'x_g93': lambda v: [['cols', 3], ['dmg', v(8, 20)]],
 'x_g94': lambda v: [['overheal', v(15, 45)]],
 'x_g95': lambda v: [['heal', v(8, 25)], ['allup', v.sec(5, 9), v(110, 125, 5)]],
 'x_g98': lambda v: [['heal', v(8, 25)], ['cleanse', 60], ['healup', v(20, 50, 5), v.sec(6, 10)]],
 'x_g99': lambda v: [['heal', v(8, 25)], ['thorn', 1, v.sec(6, 10), 'shock']],
 'x_g100': lambda v: [['dot', v(2, 3), v.sec(6, 9), '延焼'], ['gheart', 1]],
 'x_g101': lambda v: [['diag', v(5, 8)], ['critup', v(40, 70, 5), v(220, 280, 10), v.sec(3, 6)]],
 # ---- 第2段（2026-12-06）：盤面・バトルの流れの新しい効果 ----
 'ichigo': lambda v: [['clrcol', 0, v(1, 2)]],
 'mocha': lambda v: [['protlow', v(15, 40), v(30, 60, 5), v.sec(5, 10)]],
 'busy': lambda v: [['center', 2 + int(v.a > .6), v(1, 2)]],
 'camilla': lambda v: [['pick', 1, [['heal', v(20, 45)]], [['buf', 'atk', v.sec(6, 10), v(140, 200, 10)]], [['stop', v(2, 4)]]]],
 'chiyo': lambda v: [['twin', v.sec(4, 8)]],
 'gilbert': lambda v: [['absorb', v(40, 60, 5), v.sec(5, 10)]],   # 2026-12-06 本人「かばう（1色に集める）は死亡フラグになるので、ダメージ吸収に」
 'kagura': lambda v: [['onatk', 'burn', v(1, 2), v.sec(6, 10), v(3, 6)]],
 'chronoa': lambda v: [['rewind', v(5, 12)]],
 'z_a1_01': lambda v: [['heal', v(4, 10)], ['heallow', v(10, 30, 5)]],
 'z_a1_03': lambda v: [['bighalf', 1]],
 'z_a1_04': lambda v: [['onatk', 'poison', v(1, 2), v.sec(6, 10)]],
 'z_a1_07': lambda v: [['regenup', v(10, 30, 5), v.sec(6, 10)]],
 'z_a2_04': lambda v: [['critlow', v(5, 15)]],
 'z_a2_05': lambda v: [['obsclr', v(3, 8)]],
 'z_a2_06': lambda v: [['nextup', v(15, 40, 5)], ['heal', v(3, 8)]],
 'z_a3_01': lambda v: [['heal', v(5, 12)], ['nostun', v.sec(5, 10)]],
 'z_a3_04': lambda v: [['bufamp', v(20, 50, 5)]],
 'z_a3_05': lambda v: [['evo', [['bufgrow', 'def', v(5, 10), 3, v.sec(9, 15)]], [['bufgrow', 'def', v(5, 10), 3, v.sec(9, 15)], ['guts', 1]]]],
 'z_a3_06': lambda v: [['bubble', v(3, 6), v(2, 4)]],
 'z_a3_08': lambda v: [['evo', [['buf2', 'def', v.sec(4, 8), v(110, 125, 5)]], [['buf2', 'def', v.sec(4, 8), v(110, 125, 5)], ['mimic', 1]]]],
 'z_a4_03': lambda v: [['gather', v(4, 7)]],
 'z_a4_04': lambda v: [['dropup', v(10, 25, 5)]],
 'z_a4_05': lambda v: [['healdot', v(5, 15)]],
 'z_a4_09': lambda v: [['ring', v(20, 50, 5), v.sec(6, 12)]],
 'z_a4_10': lambda v: [['evo', [['cols', 1]], [['outer']]]],
 'z_a5_01': lambda v: [['weak', v(20, 50, 5), v.sec(5, 10)]],
 'z_a5_04': lambda v: [['chghalf']],
 'z_a5_08': lambda v: [['coinup', v(10, 40, 5)]],
 'z_a5_09': lambda v: [['concert', v(1, 2), v(2, 4), v.sec(5, 9)]],
 'z_a6_03': lambda v: [['swaph']],
 'z_a6_05': lambda v: [['recoil', v(10, 20), v(20, 30, 5), v(3, 6)]],
 'z_a6_08': lambda v: [['hpatk', v(20, 50, 5), v.sec(6, 10)]],
 'z_a7_01': lambda v: [['unstop']],
 'z_a7_02': lambda v: [['share', v.sec(5, 10)]],
 'z_a7_03': lambda v: [['tshuf', v(15, 30, 5), 1]],
 'z_a7_06': lambda v: [['early', v(20, 40, 5), 2]],
 'z_a7_07': lambda v: [['xshape']],
 'z_a7_08': lambda v: [['maxhp', v(20, 50, 5), v.sec(6, 10)]],
 'z_a7_09': lambda v: [['rainbow', v(2, 4)]],
 'z_a8_05': lambda v: [['sure', v.sec(6, 12)]],
 'z_a8_06': lambda v: [['heartup', v(30, 60, 5), v.sec(10, 20)]],
 'z_a8_07': lambda v: [['colcut', 'enemax', v(40, 60, 5), v.sec(6, 10)]],
 'z_a8_10': lambda v: [['foresee', v(5, 12), v.sec(10, 20)]],
 'z_vol_01': lambda v: [['attrcut', 'fire', 50, v.sec(6, 10)]],
 'z_vol_02': lambda v: [['combodmg', v(4, 10), v(10, 20, 5)]],
 'z_vol_03': lambda v: [['botrow', 'def', v(4, 8), v.sec(6, 10)]],
 'z_vol_05': lambda v: [['evo', [['heal', v(3, 8)]], [['heal', v(3, 8)], ['revive', 1]]]],
 'z_vol_09': lambda v: [['heat', v(100, 200, 10), v.sec(6, 10)]],
 'z_vol_10': lambda v: [['wpnup', v(30, 60, 5), v.sec(6, 10)]],
 'z_sea_04': lambda v: [['noobs', v.sec(10, 20)]],
 'z_sea_05': lambda v: [['dmg', v(4, 10)], ['coinup', v(5, 20, 5)]],
 'z_sea_07': lambda v: [['taunt', v(1, 3), v.sec(5, 9)]],
 'z_sea_08': lambda v: [['longline']],
 'z_sea_09': lambda v: [['confuse', v(20, 40, 5), v.sec(6, 10)]],
 'z_pyr_03': lambda v: [['colseal', v.sec(4, 8)]],
 'z_pyr_05': lambda v: [['heal', v(4, 10)], ['autoheal', v(10, 25, 5)]],
 'z_pyr_07': lambda v: [['shield', v(5, 15)]],
 'z_park_02': lambda v: [['healdeb', v(3, 8), v(4, 8)]],
 'z_park_03': lambda v: [['rotb']],
 'z_park_05': lambda v: [['jack', 3, v(5, 10), v(15, 30)]],
 'z_park_07': lambda v: [['collect', 5, 'dmg', v(20, 40, 5)]],
 'z_clk_01': lambda v: [['bufdecay', 'spd', v(40, 80, 10), v.sec(6, 10)]],
 'z_clk_03': lambda v: [['stars', v(3, 5), v(2, 4)]],
 'z_clk_04': lambda v: [['swapcol']],
 'z_clk_05': lambda v: (lambda s: [['buf', 'atk', s, v(150, 190, 10)], ['later', s, [['selfdeb', 'spd', v(15, 25, 5), 4]]]])(v.sec(5, 8)),
 'z_clk_06': lambda v: [['balance', v(30, 60, 5)]],
 'z_clk_07': lambda v: [['alter', v(20, 40, 5), 3, v.sec(9, 15)]],
 'z_clk_09': lambda v: [['every', 3, v.sec(9, 15), [['shield', v(2, 4)]]]],
 'z_clk_10': lambda v: [['debtobuf']],
 'z_a9_03': lambda v: [['bighalf', 2]],
 'z_a9_04': lambda v: [['smallnull', v(2, 4)]],
 'z_a9_08': lambda v: [['lshape', 1 + int(v.a > .5)]],
 'z_a9_09': lambda v: [['attrcut', 'dark', v(40, 60, 5), v.sec(6, 10)]],
 'x_g03': lambda v: [['arrows', 3, v(6, 12)]],
 'x_g12': lambda v: [['evade', 100 - v(20, 40, 5), v.sec(6, 10)], ['dodgespd', v(10, 20, 5), v.sec(6, 10)]],
 'x_g13': lambda v: [['star5'], ['dmg', v(5, 12)]],
 'x_g14': lambda v: [['kicks', v(4, 7), v(1, 2), v(5, 12)]],
 'x_g17': lambda v: [['interrupt', v(5, 12), v.sec(10, 20)]],
 'x_g19': lambda v: [['skheal2', v(5, 12), v.sec(10, 20)]],
 'x_g21': lambda v: [['cap', 25 - v(0, 15), v.sec(6, 12)]],
 'x_g22': lambda v: [['pick', 3, [['dmg', v(8, 16)]], [['heal', v(10, 20)]], [['stop', 2]], [['shock', 2]], [['buf', 'atk', 6, v(140, 170, 10)]], [['buf', 'def', 6, v(150, 200, 10)]], [['eslow', v(25, 40, 5), 6]], [['tempest', v(20, 35, 5)]], [['octa', v(3, 6)]], [['gheart', 1]]]],
 'x_g26': lambda v: [['every', 1, v.sec(6, 10), [['dmg', v(1, 3)]]]],
 'x_g27': lambda v: [['every', 2, v.sec(6, 10), [['bolt', v(2, 4), 1]]]],
 'x_g32': lambda v: [['bufgrow', 'atk', v(5, 10), 2, v.sec(8, 12)]],
 'x_g33': lambda v: [['botrow', 'heal', v(1, 3)]],
 'x_g39': lambda v: [['collect', 10, 'heal', v(30, 50, 5)]],
 'x_g41': lambda v: [['debhalf', v.sec(8, 15)]],
 'x_g42': lambda v: [['hint', v(4, 8)]],
 'x_g47': lambda v: [['healbuf', 'def', v(5, 10), v.sec(8, 15)]],
 'x_g48': lambda v: [['dmg', v(5, 10)], ['rows', 1]],
 'x_g54': lambda v: [['chgx', v(10, 20), 999]],
 'x_g55': lambda v: [['rotslow', v(3, 6), v.sec(6, 10)]],
 'x_g58': lambda v: [['heal', v(8, 15)], ['debxfer']],
 'x_g59': lambda v: [['leaderup', v(20, 40, 5), v.sec(10, 20)]],
 'x_g64': lambda v: [['petal', v.sec(5, 8), v(20, 40, 5)]],
 'x_g66': lambda v: [['healbuf', 'atk', v(5, 10), v.sec(8, 15)]],
 'x_g68': lambda v: (lambda s: [['buf', 'spd', s, v(160, 200, 10)], ['later', s, [['selfdeb', 'spd', 50, 3]]]])(v.sec(5, 8)),
 'x_g71': lambda v: [['every', 3, v.sec(9, 15), [['shock', 1]]]],
 'x_g74': lambda v: [['colcut', 'self', v(40, 60, 5), v.sec(6, 10)]],
 'x_g75': lambda v: [['copysk']],
 'x_g77': lambda v: [['heal', v(4, 10)], ['nospddeb', v.sec(8, 15)]],
 'x_g78': lambda v: (lambda s: [['buf', 'def', s, v(140, 180, 10)], ['later', s, [['heal', v(4, 8)]]]])(v.sec(5, 8)),
 'x_g79': lambda v: [['combodot', v(1, 2), v.sec(5, 8), v(10, 20, 5)]],
 'x_g82': lambda v: [['again']],
 'x_g86': lambda v: [['clamp', 2]],
 'x_g96': lambda v: [['slide']],
 'x_g97': lambda v: [['deflect', v(20, 40, 5), v.sec(6, 10)]],
 'x_g102': lambda v: [['every', 3, v.sec(9, 15), [['critlow', v(3, 6)]]]],
 'x_g103': lambda v: [['fire70', 70]],
}

MAIN = {'hp': lambda v: [['heal', v(5, 50)]], 'def': lambda v: [['buf', 'def', v.sec(5, 15), v(130, 300, 10)]],
        'spd': lambda v: [['buf', 'spd', v.sec(5, 15), v(120, 200, 10)]], 'atk': lambda v: [['buf', 'atk', v.sec(5, 15), v(120, 200, 10)]]}
TSUB = {
  'hp': [lambda v, og: [['regen', v(5, 50, 5), v.sec(8, 15)]], lambda v, og: [['gheart', 1]], lambda v, og: [['allup', v.sec(5, 15), v(110, 150, 5)]],
         lambda v, og: [['flip', v(110, 125), v.sec(10, 15)]], lambda v, og: [['field', v(30, 100, 10), v.sec(15, 30)]] if og else [['cleanse', v(30, 100, 10)]]],
  'def': [lambda v, og: [['buf2', 'def', v.sec(3, 15), v(120, 150, 5)]], lambda v, og: [['edeb', 'def', v.sec(3, 15), v(5, 50, 5)]],
          lambda v, og: [['reflect', v(5, 100, 5), v.sec(5, 12)]], lambda v, og: [['heal', v(5, 10)]]],
  'spd': [lambda v, og: [['eslow', v(20, 50, 5), v.sec(5, 15)]], lambda v, og: [['stop', v(2, 5)]], lambda v, og: [['chg', v(3, 10)]],
          lambda v, og: [['evade', 100 - v(40, 70, 5), v.sec(15, 30)]], lambda v, og: [['critup', v(30, 60, 5), v(200, 300, 10), v.sec(5, 30)]], lambda v, og: [['heal', v(5, 10)]]],
  'atk': [lambda v, og: [['buf2', 'atk', v.sec(5, 15), v(110, 150, 5)]], lambda v, og: [['edeb', 'atk', v.sec(5, 15), v(20, 50, 5)]],
          lambda v, og: [['dmg', v(5, 30)]], lambda v, og: [['pierce', v(30, 100, 10), v.sec(3, 15)]], lambda v, og: [['focus', v(5, 30)]], lambda v, og: [['heal', v(5, 10)]]],
}
def destroy(g, og, h):
    big = {'N': 0, 'R': 1, 'SR': 2, 'MR': 3, 'LR': 4}[g] + (1 if og else 0)
    return [[['clr', 4 + 2 * big]], [['diag', min(8, 4 + big)]], [['cross', min(13, 5 + 2 * big)]], [['rect', min(5, 2 + big // 2 + (1 if og else 0)), min(5, 2 + (big + 1) // 2)]]][h % 4]
GSUB = [lambda v, g, og, h: [['octa', v(2, 10)]], lambda v, g, og, h: destroy(g, og, h), lambda v, g, og, h: [['colorx']], lambda v, g, og, h: [['tempest', v(10, 50, 5)]]]
MODS = {'ifally', 'attrn', 'lucky', 'gamble', 'rvar', 'late', 'ramp', 'pinch', 'usestk', 'debn', 'bufn', 'echo', 'delay', 'early'}
def kinds(L):
    out = set()
    for x in L:
        if x[0] == 'evo': out |= kinds(x[1]) | kinds(x[2]); continue
        out.add(x[0] + (x[1] if x[0] in ('buf', 'buf2', 'edeb') else ''))
        if x[0] in ('bufgrow', 'bufdecay'): out.add('buf' + x[1])
        if x[0] == 'alter': out |= {'bufatk', 'bufdef'}
        if x[0] == 'botrow' and x[1] == 'def': out.add('bufdef')
        if x[0] in ('hpatk', 'wpnup', 'concert'): out.add('buf2atk')
        if x[0] in ('healdot', 'healdeb', 'protlow', 'regenup'): out.add('heal')
        if x[0] == 'healbuf': out.add('buf' + x[1])
        if x[0] in ('pick', 'later', 'every'):
            for L in (x[2:] if x[0] == 'pick' else [x[2]] if x[0] == 'later' else [x[3]]): out |= kinds(L)
    out |= {'buf2' + x[1] for x in L if x[0] == 'buf2'} | {'buf' + x[1] for x in L if x[0] == 'buf2'}
    return out

def build(cid, kind):
    c = C[cid]; g, ty = c['g'], c['t']; og = kind == 'ougi'
    tilt = TILT[H(cid) % len(TILT)]
    vu, vm, vs = V(g, kind, tilt, 'uq'), V(g, kind, tilt, 'main'), V(g, kind, tilt, 'sub')
    uq = U[cid](vu)
    mods = [x for x in uq if x[0] in MODS]; body = [x for x in uq if x[0] not in MODS]
    main = MAIN[ty](vm)
    if kinds(main) & kinds(body): main = []                 # 固有スキルと同じ種類ならメインは省く（重ならない）
    fx = body + main                                       # 固有スキルを先頭に（説明でも先に出る）
    nt = 1 if (kind == 'sp' or g == 'R') else 2
    h = H(cid, kind)
    got = 0
    for i in range(len(TSUB[ty]) * 3):
        if got >= nt: break
        new = TSUB[ty][(h + i * 7) % len(TSUB[ty])](vs, og)
        if kinds(new) & kinds(fx) or (ty == 'hp' and new[0][0] == 'heal'): continue
        fx += new; got += 1
    got = 0
    for i in range(len(GSUB) * 3):
        if got >= nt: break
        new = GSUB[(h * 3 + i * 5) % len(GSUB)](vs, g, og, h)
        if kinds(new) & kinds(fx): continue
        fx += new; got += 1
    return mods + fx

out = {}
for cid in U:
    c = C[cid]
    d = {'sp': build(cid, 'sp')}
    if c['g'] != 'N': d['ougi'] = build(cid, 'ougi')
    out[cid] = d
# 同じグレード・同じ中身（数字まで）のキャラがいないか
seen = {}
for cid, d in out.items():
    k = C[cid]['g'] + json.dumps(d, ensure_ascii=False)
    if k in seen: print('SAME', cid, seen[k])
    seen[k] = cid
js = '  const SKILL_V2 = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';'
s = open(F, encoding='utf-8').read()
s2 = re.sub(r'  const SKILL_V2 = .*?;\n', lambda m: js + '\n', s, count=1, flags=re.S) if 'const SKILL_V2 =' in s else None
if s2 is None: print('no SKILL_V2 marker'); sys.exit(1)
open(F, 'w', encoding='utf-8').write(s2)
print('chars', len(out))

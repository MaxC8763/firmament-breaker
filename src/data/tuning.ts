// 可調數值集中在這裡；單位是 1920×1080 畫面上的像素、毫秒

import type { BossNature } from '../combat/ko';

/** 地平線的 y：主角腳底踩在這條線上 */
export const GROUND_Y = 900;
/** 一般的地圖寬：兩個畫面，兩端是牆 */
export const WORLD_WIDTH = 3840;

/** 戰鬥邏輯固定每秒 60 個 tick */
export const TICK_HZ = 60;
/** 毫秒換成 tick 數 */
export const ticks = (ms: number) => Math.round((ms * TICK_HZ) / 1000);

/** 主角與敵人共用的重力 */
export const GRAVITY = 3000;

export const INPUT = {
  /** 同一個方向連按兩下的間隔在這之內，按著就是跑 */
  doubleTapMs: 250,
  /** 還不能行動時按下的鍵保留多久：比 X1、X2、C、D 的收招（167 ms）長，收招中按的都算數 */
  bufferMs: 200,
};

export const HERO = {
  /** 入口：地圖左端 */
  startX: 240,
  /** 改了要重算產生器裡走路每一張的時間，腳才不會打滑 */
  walkSpeed: 400,
  /** 改了要重算產生器裡跑步每一張的時間，也要看跳躍挑戰的間距還擋不擋得住 */
  runSpeed: 640,
  /** 空中轉向後、或不是跑跳時的水平速度 */
  airTurnSpeed: 400,
  gravity: GRAVITY,
  /** 起跳速度由高度在 60 Hz 步長下反推 */
  jumpHeight: 300,
  doubleJumpHeight: 220,
  maxFallSpeed: 1500,
  /** 走出平台邊緣後，這段時間內按 Z 還是一般跳（coyote time） */
  coyoteMs: 117,
  /** 停止奔跑與跑＋X 的滑行距離：從跑速等減速到 0，約一個地板方格 */
  brakeDistance: 240,
  /** 滑行開始時身體往後仰幾度，跟著速度慢慢站直；只轉畫面 */
  brakeLean: 6,
  /** 滑行中按著反方向，減速快幾倍 */
  brakeTurnFactor: 6.5,
  /** 跑步、滑行中按反方向出 X：當下轉身，往原來方向的動能用這麼多倍的減速滑完 */
  turnSlashBrakeFactor: 3.5,
  /** X 連段在揮砍期間往前踏的距離（先快後慢），X2＋X3 合計一個地板方格；抵掉小兵每次受擊的擊退，X3 才打得到 */
  lunge: { x1: 0, x2: 80, x3: 160 },
  /** 往前踏在判定開始前多久起步；之前站定蓄力 */
  lungeLeadMs: 83,
  /** 空中揮砍期間往上帶的距離：像在空中往前游 */
  lift: { x1: 0, x2: 16, x3: 32 },
  /** 空中每一招開始時，跳躍帶來的垂直速度剩幾成 */
  airSlashDamp: 0.3,
  /** 空中揮砍期間（預備＋判定）重力剩幾成 */
  airSlashGravity: 0.3,
  hpMax: 1000,
  mpMax: 300,
  /** MP 自然回復：每秒幾點（暫停、命中停頓、死亡時不回） */
  mpPerSecond: 2,
  hurtMs: 300,
  knockback: 120,
  /** 被打後無敵多久（含硬直） */
  invulnMs: 1000,
  /** 受擊閃白多久 */
  flashMs: 100,
  /** 在地面待機、沒按任何遊戲鍵這麼久就打盹 */
  dozeMs: 10000,
  /** 待機的呼吸：以腳底為基準上下伸縮的週期與幅度 */
  breathMs: 2000,
  breathScale: 0.02,
  /** MP 不夠時按技能：MP 條閃白兩下的時間 */
  mpFlashMs: 300,
};

/**
 * 鏡頭水平跟著主角：每幀補上 follow 比例的距離。
 * 跑步與跑跳時往前進方向多移 lead px，看得到比較遠的前方；等速移動，從 0 移完要 leadMs，不跑了用同樣的速度移回來
 */
export const CAMERA = { follow: 0.15, lead: 160, leadMs: 500 };
/** 毒煙噴口：冒泡預告、噴、停各多久，同一張圖的下一個晚 gapMs；噴出來多長多寬、碰到扣多少 */
export const VENT = { warnMs: 600, blowMs: 1500, restMs: 1900, gapMs: 1000, length: 300, width: 160, damage: 60 };
/** 被黏網纏住：移動速度與跳躍高度剩多少（怪物被纏住也一樣）、揮幾段解除、解除後多久不會再被纏住、被揮砍與破掉的圖各顯示多久 */
export const WEB = { slow: 0.4, cuts: 3, immuneMs: 1000, cutMs: 250, tearMs: 300 };
/** 移動平台：每秒幾 px、兩端各停多久 */
export const MOVER = { speed: 180, stopMs: 500 };
/** 礦山的鏡頭上下也跟：腳底放在畫面中間，下面看得到半個畫面，跳下去之前看得見坑底 */
export const CAVE_FOLLOW_Y = 0.2;
/** 進跳躍挑戰先看路線：鏡頭從入口移到終點、停一下、移回來 */
export const TOUR = { goMs: 2500, holdMs: 1000, backMs: 1500 };

/**
 * X 連段出招期間（預備到收招結束）和前方的敵人保持間距：往前、滑行、空中保持的水平速度只走到剩 gap 為止；
 * 敵人走得更近就往後退，退不了（牆、平台邊緣）就停住
 */
export const X_SPACING = {
  /** 主角 hurtbox 前緣和敵人 hurtbox 之間保持的距離 */
  gap: 24,
  /** 照敵人走近的速度，預測這段時間後的間距：1 格 */
  lookaheadMs: 83,
  /** 被往後推的最高速度（px/s）：要大於小兵的 120 才跟得上，60 Hz 時每 tick 3 px */
  pushSpeed: 180,
};

/**
 * C 裂空刃：消耗 MP、突進距離；路徑上碰到的敵人各 1 段，同一次只在第一次造成傷害時停頓。
 * 距離太短的話會停在敵人面前、直接撞上去。突刺是等速，2160 px/s；時間是圖的格數
 */
export const DASH = {
  cost: 10,
  distance: 720,
  /** 突刺大約多久：估計巨蛛這段時間走到哪 */
  ms: 333,
  /** 前方的敵人在這個距離內（劍尖搆得到）按反方向＋X：穿過去回頭砍 */
  near: 176,
  /** 終點壓到敵人時，移到它後方（或前方）再多留的空間 */
  gap: 8,
  damage: 40,
  mp: 5,
  /** 打中時雙方一起停住：這段時間按 X 就在原地接著砍，沒按才衝過去 */
  hitstopMs: 150,
};

/**
 * 裂空刃突刺的畫面，不影響判定。ghost＝每隔 everyPx 留下一個染成淡藍色的分身，lifeMs 內淡出；
 * streak＝沿著劍的一條光：從突刺開始的地方到前方 tip（劍尖），離腳底 up 高（空中的圖劍比較高，用 upAir），最寬的地方在劍尖後面 head，突刺結束後 fadeMs 收掉；layers 由下往上疊，half＝一半的粗細
 */
export const DASH_FX = {
  ghost: { everyPx: 120, lifeMs: 367, alpha: 0.75, tint: 0x9cb8ff },
  streak: { tip: 150, up: 92, upAir: 120, head: 90, fadeMs: 233, layers: [{ half: 20, color: 0x59c8ff, alpha: 0.5 }, { half: 8, color: 0xffffff, alpha: 0.9 }] },
};

/** 必殺技共通：發動時全畫面白閃 */
export const SUPER = { flashMs: 100 };

/** A 爆破疾風斬：閃光 → cut-in → 斬擊；斬擊判定開始時生成長條劍氣，固定在發動的位置，劍氣消失＝施放結束 */
export const SUPER_A = {
  cost: 300,
  /** 飛入與退場固定佔 600，多出來的都是立繪停住的時間（不能小於 600） */
  cutinMs: 900,
  damage: 40,
  mp: 5,
  hitstopMs: 60,
  /**
   * 長條劍氣：斬擊的判定開始之前 preRollMs 生成（先出現風眼），從判定開始造成傷害 lifeMs，傷害結束時施放也結束；
   * 收尾的畫面照時間表再播完，不造成傷害。對同一個敵人最多 maxHits 段、每段間隔 intervalMs；多段攻擊不停頓
   */
  beam: { preRollMs: 100, lifeMs: 900, maxHits: 15, intervalMs: 60, damage: 80, mp: 3 },
};

/**
 * S 御劍術：畫面內至少 1 個敵人才能發動；飛劍從手上出發，在畫面內的敵人之間來回連刺：刺中後再穿過 overshoot 才轉向，
 * 下一個目標是剛刺中的以外最近的敵人（沒死的只剩一個就折返再刺）；刺滿 maxHits 下或敵人都死了，以同樣的速度飛回手上
 */
export const SUPER_S = {
  cost: 200,
  /** 每刺中一下：HP 120 的雜兵兩下就倒，一次 10 下清得掉 5 隻 */
  damage: 60,
  mp: 5,
  hitstopMs: 50,
  maxHits: 10,
  overshoot: 160,
  /** 飛劍的速度（px/s，每個 tick 90 px）；總時間超過 maxMs 就中止，劍瞬間回到手上 */
  speed: 5400,
  maxMs: 3000,
  /** 轉向時的十字閃光：growMs 內從 fromScale 放到 1 倍，同時從 -spinDeg 順時針轉到 0°（正十字）；之後 fadeMs 淡出 */
  flash: { growMs: 150, fadeMs: 150, fromScale: 0.2, spinDeg: 90 },
  /**
   * 手的位置（相對腳底，x 往面向的前方、y 往上，px）：throw＝擲劍出手格的手，飛劍從這裡出發；
   * catch＝接住格裡那把劍的中心，飛劍飛回這裡。空中版的圖另有一組
   */
  hands: {
    ground: { throw: { x: 89, y: 135 }, catch: { x: 15, y: 210 } },
    air: { throw: { x: 80, y: 150 }, catch: { x: 16, y: 220 } },
  },
};

/** D 旋風刀：上揮的斬擊，範圍是正面到上方的 3/4 圓；斬擊的判定結束時在扇形的圓心生成暴風圈 */
export const SUPER_D = {
  cost: 100,
  damage: 40,
  mp: 5,
  hitstopMs: 60,
  /**
   * 暴風圈：往施放時的面向以 speed（px/s）前進 lifeMs，對同一個敵人最多 maxHits 段、每段間隔 intervalMs；不傷主角。
   * speed 比 X 連段往前的平均速度（約 206 px/s）快一點，邊走邊打的主角跟得上。
   * knockback＝每次命中的擊退距離，比其他攻擊的 ENEMY.knockback 短：暴風圈會穿過敵人，敵人留在 X 連段打得到的地方
   */
  storm: { lifeMs: 2000, maxHits: 10, intervalMs: 200, damage: 10, mp: 1, speed: 240, knockback: 10 },
};

/** 真空切劍氣：X3 判定開始時在主角前方生成，往前飛 */
export const WAVE = {
  distance: 480,
  lifeMs: 400,
  /** 生成位置相對主角腳底；x 是面向的前方 */
  spawnX: 120,
  spawnY: -120,
  /** 對同一個敵人最多 5 段、每段間隔 50 ms */
  maxHits: 5,
  intervalMs: 50,
  damage: 10,
  mp: 1,
};

/** X1–X3 的斬擊：每個敵人 1 段 */
export const SLASH = {
  damage: 40,
  mp: 5,
  /** 命中瞬間的停頓 */
  hitstopMs: 60,
};

/** 音效：同一個攻擊實例的命中音效至少隔 hitGapMs 才再播；暴風圈都消失後，風聲在 windFadeMs 內淡出 */
export const SOUND = { hitGapMs: 80, windFadeMs: 150 };

/** 標題、開場、大地圖用得到的檔（圖與音效的檔名）：先載這些就開始，其餘的看得到標題之後才在背後載。這三個場景用到新的檔就加進來 */
export const FIRST_FILES = ['title_sword', 'title_logo', 'opening_meteor', 'opening_wake', 'world_map', 'pickup'];

/** 每首音樂（assets/music/ 的檔名）的音量（0～1）：原檔的響度不同，調到聽起來差不多大聲 */
export const MUSIC_GAIN = { gemlight: 0.7, berry_trail: 0.55, sunbeam_dash: 0.6, horn_rush: 0.6, distorted_life: 0.34, obsidian_pulse: 0.42, rabbit_revel: 0.54, silken_fumes: 0.44, hundred_legs: 0.45 };
/** 音樂，整首循環 */
export type Music = keyof typeof MUSIC_GAIN;
export const MUSIC = Object.keys(MUSIC_GAIN) as Music[];

/** 森林怪物出招的音效（assets/sfx/ 的檔名） */
export type FoeSfx = 'slime_jump' | 'slime_spit' | 'monster_dash' | 'large_monster_dash' | 'large_monster_impact' | 'giant_slime_body_slam' | 'rabbit_chief_paw' | 'void_pillar_break' | 'void_emerge' | 'slime_king_jump' | (typeof SPIDER_SFX)[number];
/** 深淵巨蛛自己的音效（assets/sfx/ 的檔名）：登場的咆哮、被打倒、重擊出手前的警告 */
export const SPIDER_SFX = ['spider_intro', 'spider_ko', 'spider_warn'] as const;
/** 原檔比其他音效大聲很多的，播放時調小（0～1）；沒列的照原音量 */
export const SFX_GAIN: Partial<Record<string, number>> = { slime_king_jump: 0.35 };

/** 有自己一組音效的事件 */
export type SfxEvent = 'swing' | 'slash_hit' | 'hero_hurt' | 'a_beam_wind' | 'a_beam_cut' | 'd_storm_hit';

/**
 * 一個事件的音效：keys 是 assets/sfx/ 的檔名，照順序輪流播；gain 是播放的音量（0～1）。
 * 命中類可以另外給攻擊實例第一聲的音量 firstGain，與連打（距上一聲不到 SFX_MIX.rapidBelowTicks）的音量 rapidGain
 */
export interface SfxEventSpec {
  keys: readonly string[];
  gain: number;
  firstGain?: number;
  rapidGain?: number;
}

export const SFX_EVENTS: Record<SfxEvent, SfxEventSpec> = {
  /** X1～X3 揮砍（地面與空中），揮空也播 */
  swing: { keys: ['swing_a_01', 'swing_a_02', 'swing_a_03'], gain: 0.74 },
  /** X 連段與爆破疾風斬的斬擊命中 */
  slash_hit: { keys: ['slash_hit_a_01', 'slash_hit_a_02', 'slash_hit_a_03'], gain: 0.92 },
  /** 主角受傷；被反射的彈丸打中敵人也播這一組 */
  hero_hurt: { keys: ['hero_hurt_cut_a_01', 'hero_hurt_cut_a_02', 'hero_hurt_cut_a_03', 'hero_hurt_cut_a_04'], gain: 1 },
  /** 長條劍氣生成時的風聲（播一次、不循環） */
  a_beam_wind: { keys: ['a_beam_wind_b'], gain: 0.95 },
  /** 長條劍氣命中 */
  a_beam_cut: { keys: ['a_beam_cut_c1_01', 'a_beam_cut_c1_02', 'a_beam_cut_c1_03', 'a_beam_cut_c1_04'], gain: 0.92, firstGain: 0.96, rapidGain: 0.75 },
  /** 暴風圈與真空切劍氣命中 */
  d_storm_hit: { keys: ['d_storm_hit_b1_01', 'd_storm_hit_b1_02', 'd_storm_hit_b1_03', 'd_storm_hit_b1_04'], gain: 0.87, firstGain: 0.93, rapidGain: 0.69 },
};

/**
 * 音效的時機與混音：距上一聲不到 rapidBelowTicks 算連打；揮劍在第一個判定格的 swingLeadTicks 前播；
 * 同一個 tick 有斬擊命中，又有長條劍氣的第一聲時，兩者改用 overlap 的音量
 */
export const SFX_MIX = { rapidBelowTicks: 8, swingLeadTicks: 3, overlap: { slash: 0.45, firstCut: 0.74 } };

/** 地圖上的道具：碰到就吃掉，超過上限的部分捨去 */
export const ITEM = { hp: 300, mp: 100 };

/** 雜兵共用：受擊反應與碰撞傷害 */
export const ENEMY = {
  hurtMs: 300,
  knockback: 40,
  /** 受擊閃白多久 */
  flashMs: 100,
  /** 碰到主角造成的傷害 */
  contactDamage: 50,
};

/**
 * 霸體看得到的樣子：貼圖外圍的實線外框粗 outlinePx；打破時整隻閃 flashMs，結束的那一刻外框消失、碎片飛出來。
 * 外框、閃光、碎片與回復的光環都是同一個 color
 */
export const ARMOR_FX = { color: 0xffe45c, outlinePx: 3, flashMs: 150 };

/**
 * 一套背景的光影，沒給的就不畫。fog＝霧，蓋在遠景、中景上各多濃；shafts＝斜射的光束；grade＝背景乘上的顏色；edge＝暗角；
 * halo＝主角背後的柔光，中心離腳底 up；motes＝光點；shadow＝腳下的陰影多濃
 */
export interface Mood {
  fog?: { color: number; far: number; mid: number };
  shafts?: { color: number; alpha: number };
  grade?: number;
  edge?: { color: number; alpha: number };
  halo?: { color: number; alpha: number; r: number; up: number };
  motes?: { colors: number[]; alpha: number };
  shadow?: number;
}
export const MOODS = {
  mine: {
    fog: { color: 0x6fa3b8, far: 0.4, mid: 0.2 },
    grade: 0xb4bcd6,
    edge: { color: 0x04060f, alpha: 0.85 },
    halo: { color: 0xbfe2ff, alpha: 0.2, r: 350, up: 120 },
    motes: { colors: [0x9fe8ff, 0xd9b8ff], alpha: 0.8 },
    shadow: 0.5,
  },
  forest_void: {
    fog: { color: 0xff9a7a, far: 0.4, mid: 0.3 },
    shafts: { color: 0xff9c70, alpha: 0.32 },
    grade: 0xcdb2bc,
    edge: { color: 0x1c0716, alpha: 0.8 },
    halo: { color: 0xffd9c4, alpha: 0.16, r: 350, up: 120 },
    motes: { colors: [0xff7a55, 0xffc08a], alpha: 0.9 },
    shadow: 0.5,
  },
  /** 明亮的森林：只有光束與遠近 */
  forest: { fog: { color: 0xfff6c8, far: 0.6, mid: 0.5 }, shafts: { color: 0xfff0b0, alpha: 0.3 } },
  /** 城鎮：維持清爽，只讓人站在地上 */
  salgia: { shadow: 0.4 },
} satisfies Record<string, Mood>;
/** 會發光的擺設：光暈的中心離底部中心多遠、半徑、多亮 */
export const PROP_GLOWS: Partial<Record<string, { color: number; r: number; alpha: number; x: number; up: number }>> = {
  lamp: { color: 0xffb45a, r: 330, alpha: 0.6, x: 25, up: 95 },
  mushrooms: { color: 0x64f0d8, r: 260, alpha: 0.4, x: 0, up: 60 },
};

/** 長衝刺撞牆：畫面震動多久、幅度（畫面大小的幾倍） */
export const WALL_SHAKE = { ms: 250, intensity: 0.006 };

/** 打倒頭目的音效（assets/sfx/ 的檔名） */
export const KO_SFX = ['ko_creature', 'ko_blade', 'ko_void', 'ko_crystal'] as const;
export type KoSfx = (typeof KO_SFX)[number];
/** 暫停畫面的音效（assets/sfx/ 的檔名）：打開、方向鍵、按 Z、離開 */
export const PAUSE_SFX = ['pause_open', 'pause_move', 'pause_select', 'pause_close'] as const;
/**
 * 打倒頭目的演出：全長 ms；gain＝音效的音量；場上的招式在 fadeMs 內淡出；整個關卡放慢到 1/slow，到 slowMs 為止。
 * 鏡頭在 zoomInMs 內拉近到 zoom 倍，慢動作結束後拉回來；畫面只震一次，從 shake（畫面上的 px）慢慢減弱，到 shakeMs 停。
 * 四周的集中線：不透明度 lineAlpha，每 lineMs 換一組
 */
export const KO = { ms: 3000, gain: 0.8, fadeMs: 300, slow: 6, slowMs: 2600, zoom: 1.6, zoomInMs: 200, shake: 24, shakeMs: 2000, lineAlpha: 0.5, lineMs: 80 };

/**
 * 森林怪物的一招：主角在水平 range 內（有 minRange 的還要比它遠）、距上次出招的開始滿 everyMs 才出；預備 windupMs → 攻擊 → 收招 recoverMs。
 * 有 firstMs 的，開戰後先等這麼久才會用。攻擊期間碰到主角造成 damage（取代一般的碰撞傷害），一次攻擊只打中一次。預備結束、攻擊開始的那一刻播 sfx
 */
export type ForestAttack = { minRange?: number; range: number; everyMs: number; firstMs?: number; windupMs: number; recoverMs: number; damage: number; sfx: FoeSfx } & (
  /** 飛撲：跳到 px 遠、最高 height；gravity＝在空中的重力是平常的幾倍，跳得高又不會變慢；aim＝落在起跳那一刻主角的位置，最遠 px；landSfx＝落地的音效；dazed＝收招時暈住，碰到不受傷 */
  | { type: 'leap'; px: number; height: number; gravity?: number; aim?: boolean; landSfx?: FoeSfx; dazed?: boolean }
  /** 突刺：貼地在 ms 內衝 px 遠 */
  | { type: 'dash'; px: number; ms: number }
  /**
   * 長衝刺：貼地用 speed（px/s）一路衝到牆，撞牆後暈 recoverMs，暈的時候碰到不受傷。
   * bounce＝坐倒的那一張（長衝刺的最後一張）開始時，在 ms 內往回彈 px，圖離地最高 height；
   * pawSfx＝預備時換到刨下去那一格的音效，wallSfx＝撞牆的音效
   */
  | { type: 'charge'; speed: number; pawSfx: FoeSfx; wallSfx: FoeSfx; bounce: { px: number; ms: number; height: number } }
  /**
   * 融化突襲：預備和長衝刺一樣刨地（pawSfx），接著融化成一灘，貼地用 speed（px/s）滑到融化那一刻主角的位置，之後不追蹤；
   * 停下冒泡 bubbleMs，再往上竄出 riseMs（riseSfx）。一灘的時候不傷人也打不到；recoverMs 是重新成形，打得到、碰到不受傷
   */
  | { type: 'burst'; speed: number; bubbleMs: number; riseMs: number; pawSfx: FoeSfx; riseSfx: FoeSfx }
  /**
   * 連續泰山壓頂：預備是深蹲；trackMs 有幾項就跳幾次。每一跳：riseMs 內跳到離地 top（畫面外）→ 影子用最快 speed（px/s）跟著主角 trackMs
   * → 影子固定 lockMs → fallMs 內落下（damage、landSfx）→ 停頓 landMs，最後一跳是暈住 recoverMs。在畫面外打不到，只有落下時傷人；每次起跳播 sfx、落地揚起 dustWidth 寬的塵
   */
  | { type: 'slam'; riseMs: number; top: number; trackMs: number[]; speed: number; lockMs: number; fallMs: number; landMs: number; landSfx: FoeSfx; dustWidth: number }
  /** 吐球：拋物線飛 flyMs，落在主角的位置、至少 minPx 遠，最高點在出手點上方 peak；出手點在腳底前方 muzzleX、上方 muzzleY。damage 是球的傷害 */
  | { type: 'spit'; flyMs: number; peak: number; minPx: number; muzzleX: number; muzzleY: number }
);
/** 森林怪物的數值 */
export interface ForestFoe {
  hp: number;
  /** 主角在水平這個距離內就靠近 */
  chaseRange: number;
  /** 靠近到這個距離就停下；沒有就一直靠近 */
  stopRange?: number;
  armorHits: number;
  breakMs: number;
  breakStaggerMs: number;
  /** 一彈一彈地前進：每下 px 遠、圖離地 height，平均 speed（px/s） */
  hop: { px: number; height: number; speed: number };
  attacks: ForestAttack[];
  /** 打完一招至少隔這麼久才出下一招；沒有就只看每一招的 everyMs */
  gapMs?: number;
  /** 破甲中站在原地、不出招，霸體回復後再站這麼久才行動；沒有就是硬直結束馬上行動 */
  wakeMs?: number;
  /** 頭目：血條上顯示的名字 */
  boss?: string;
  /** 頭目的種類：決定打倒時的音效，沒給當成生物體 */
  nature?: BossNature;
}
export type ForestKind = 'slime' | 'poison_slime' | 'horned_rabbit' | 'big_slime' | 'rabbit_chief' | 'void_rabbit' | 'slime_king';
/** 角兔頭目與異空角兔頭目共用的頂角突刺 */
const CHIEF_STAB: ForestAttack = { type: 'dash', range: 260, everyMs: 2000, windupMs: 400, recoverMs: 500, damage: 80, sfx: 'large_monster_dash', px: 240, ms: 300 };
export const FOREST: Record<ForestKind, ForestFoe> = {
  /** 史萊姆：X 斬擊一下就倒 */
  slime: {
    hp: 40, chaseRange: 600, armorHits: 0, breakMs: 0, breakStaggerMs: 0,
    hop: { px: 60, height: 20, speed: 80 },
    attacks: [{ type: 'leap', range: 240, everyMs: 2000, windupMs: 500, recoverMs: 500, damage: 50, sfx: 'slime_jump', px: 240, height: 120 }],
  },
  /** 毒液史萊姆：保持距離，吐拋物線的酸液球。peak 再低，主角在最遠處朝牠走就會被球擦到頭 */
  poison_slime: {
    hp: 40, chaseRange: 900, stopRange: 500, armorHits: 0, breakMs: 0, breakStaggerMs: 0,
    hop: { px: 45, height: 20, speed: 60 },
    attacks: [{ type: 'spit', range: 700, everyMs: 2500, windupMs: 600, recoverMs: 400, damage: 60, sfx: 'slime_spit', flyMs: 900, peak: 260, minPx: 120, muzzleX: 40, muzzleY: 80 }],
  },
  /** 角兔：跑得快，壓低身體用角突刺 */
  horned_rabbit: {
    hp: 120, chaseRange: 600, armorHits: 0, breakMs: 0, breakStaggerMs: 0,
    hop: { px: 90, height: 40, speed: 150 },
    attacks: [{ type: 'dash', range: 260, everyMs: 2000, windupMs: 400, recoverMs: 500, damage: 80, sfx: 'monster_dash', px: 240, ms: 300 }],
  },
  /** 大史萊姆：有霸體，撲向主角重壓 */
  big_slime: {
    hp: 360, chaseRange: 600, armorHits: 8, breakMs: 2500, breakStaggerMs: 1200,
    hop: { px: 50, height: 15, speed: 50 },
    attacks: [{ type: 'leap', range: 480, everyMs: 3000, windupMs: 800, recoverMs: 700, damage: 120, sfx: 'slime_jump', px: 480, height: 240, aim: true, landSfx: 'giant_slime_body_slam' }],
  },
  /** 角兔頭目：近的用突刺，遠的刨地長衝刺，撞牆會暈 */
  rabbit_chief: {
    boss: '角兔頭目',
    nature: 'creature',
    hp: 1800, chaseRange: 2000, armorHits: 12, breakMs: 3000, breakStaggerMs: 1200,
    hop: { px: 120, height: 50, speed: 160 },
    gapMs: 1500,
    wakeMs: 1000,
    attacks: [
      CHIEF_STAB,
      { type: 'charge', minRange: 400, range: 2000, firstMs: 2000, everyMs: 4000, windupMs: 800, recoverMs: 1500, damage: 150, sfx: 'large_monster_dash', speed: 900, pawSfx: 'rabbit_chief_paw', wallSfx: 'large_monster_impact', bounce: { px: 90, ms: 250, height: 24 } },
    ],
  },
  /** 異空角兔頭目：刨地之後不衝刺，融化滑到主角腳下再竄出來 */
  void_rabbit: {
    boss: '異空角兔頭目',
    nature: 'void',
    hp: 2000, chaseRange: 2000, armorHits: 14, breakMs: 3000, breakStaggerMs: 1200,
    hop: { px: 120, height: 50, speed: 160 },
    gapMs: 1500,
    wakeMs: 1000,
    attacks: [
      CHIEF_STAB,
      { type: 'burst', minRange: 400, range: 2000, everyMs: 5000, windupMs: 800, recoverMs: 1200, damage: 150, sfx: 'large_monster_dash', speed: 900, bubbleMs: 400, riseMs: 300, pawSfx: 'rabbit_chief_paw', riseSfx: 'large_monster_dash' },
    ],
  },
  /** 史萊姆王：平常撲過來重壓，每隔一陣子連續三次跳出畫面再壓下來。能用三連跳時先用，不然永遠輪不到 */
  slime_king: {
    boss: '史萊姆王',
    nature: 'void',
    hp: 3600, chaseRange: 2000, armorHits: 24, breakMs: 4000, breakStaggerMs: 1500,
    hop: { px: 80, height: 20, speed: 60 },
    gapMs: 1500,
    wakeMs: 1000,
    attacks: [
      { type: 'slam', range: 2000, firstMs: 20_000, everyMs: 20_000, windupMs: 600, recoverMs: 1800, damage: 300, sfx: 'slime_king_jump', riseMs: 400, top: 1100, trackMs: [1000, 600, 600], speed: 900, lockMs: 900, fallMs: 300, landMs: 400, landSfx: 'large_monster_impact', dustWidth: 620 },
      { type: 'leap', range: 700, everyMs: 3000, windupMs: 900, recoverMs: 1000, damage: 150, sfx: 'slime_king_jump', px: 640, height: 480, gravity: 1.5, aim: true, landSfx: 'giant_slime_body_slam', dazed: true },
    ],
  },
};

/** 各種雜兵的數值；chaseRange＝主角在水平這個距離內就追；armorHits＝霸體段數（0＝沒有霸體）、
 * breakMs＝破甲多久、breakStaggerMs＝打破霸體的那一擊硬直多久（算在破甲時間裡，不能比它長） */
export const ENEMIES = {
  /** A 小兵 */
  grunt: { hp: 120, speed: 120, chaseRange: 600, armorHits: 0, breakMs: 0, breakStaggerMs: 0 },
  /** B 砲手：不動；主角在水平 range 內，每 intervalMs 朝主角那側水平射一發，彈丸從腳底前方 muzzleX、上方 muzzleY 出來 */
  gunner: { hp: 120, armorHits: 0, breakMs: 0, breakStaggerMs: 0, range: 900, intervalMs: 2000, bulletSpeed: 500, bulletDamage: 60, muzzleX: 90, muzzleY: 110 },
  /** C 重甲兵：主角在揮擊範圍內、距上次揮擊滿 swingEveryMs 才揮；揮擊的預備、判定、收招照 attack 動作的格 */
  heavy: { hp: 360, speed: 60, chaseRange: 600, armorHits: 8, breakMs: 2500, breakStaggerMs: 1200, swingEveryMs: 3000, swingDamage: 120 },
  /**
   * 異空柱：打得碎的柱子，不移動、不硬直、碰到不受傷。主角在水平 range 內每 everyMs 生 1 隻異空擬體，自己生的最多同時 max 隻；
   * 生之前 warnMs 換圖預告，擬體從柱子中心往主角那一側 spawnX 冒出，先站 emergeMs 才行動，這段時間碰到不受傷
   */
  void_pillar: { hp: 240, armorHits: 0, breakMs: 0, breakStaggerMs: 0, range: 1400, everyMs: 6000, warnMs: 500, max: 3, spawnX: 95, emergeMs: 500 },
  /**
   * 礦坑蜘蛛：在水平 sight.x、上下 sight.y 以內看得到主角，靠近到 stopRange 就停；主角被纏住時用 rushSpeed 趕過去。
   * bite＝range 內、上下差 reachY 以內就預備、往前跳 px 遠、height 高咬人；
   * leaps＝跳到底下的平台時試哪幾種水平速度（px/s），高度與預備同 bite；
   * spit＝比 bite.range 遠時吐黏網：球從 muzzle 出手、飛 flyMs，最高點至少在出手點上方 peak
   */
  mine_spider: {
    hp: 120, speed: 160, rushSpeed: 260, sight: { x: 700, y: 400 }, stopRange: 60, armorHits: 0, breakMs: 0, breakStaggerMs: 0,
    bite: { range: 300, reachY: 220, everyMs: 2000, windupMs: 400, recoverMs: 500, damage: 70, px: 260, height: 80, sfx: 'monster_dash' as FoeSfx },
    leaps: [350, 450, 550, 650],
    spit: { everyMs: 3000, windupMs: 500, recoverMs: 400, sfx: 'slime_spit' as FoeSfx, flyMs: 900, peak: 260, muzzleX: 40, muzzleY: 60 },
  },
  /**
   * 深淵巨蛛：站著時腳打不到也不傷人。speed＝走路與後退、margin＝身體中心離兩端的牆至少多遠、gapMs＝兩招之間至少隔多久、riseMs＝破甲結束站起來多久。
   * bite＝斜咬：後拉 windupMs，到第 lockMs 鎖定位置，lungeMs 咬下，頭停 holdMs；stomp＝重踏：抬起 windupMs、downMs 踩下，踩到 area（相對腳底中心）裡的才受傷，前腳停 holdMs；
   * rain＝天花板落蛛：HP 剩一半以下才用，走到中央、蹲下 crouchMs、leapMs 跳到離地 lift；敲 beats 下、每下隔 beatMs，每下在主角的 x 出現影子，warnMs 後礦坑蜘蛛從離地 dropFrom 以 dropSpeed 掉下來；
   * 影子固定 aimMs 後 fallMs 落下，停 landMs、揚起 dustWidth 寬的塵
   */
  abyss_spider: {
    boss: '深淵巨蛛', nature: 'creature' as BossNature, hp: 2800, armorHits: 28, breakMs: 5000, breakStaggerMs: 5000,
    speed: 220, turnMs: 500, margin: 480, gapMs: 500, riseMs: 800, deathMs: 700,
    // 進場：從畫面外跨 steps 大步走到主角前方 to px；一步 stepMs，其中 moveMs 在跨，剩下的停著
    enter: { to: 650, steps: 5, stepMs: 1150, moveMs: 800, sfx: 'large_monster_impact' as FoeSfx },
    // 走到定位後的咆哮：往後仰 windupMs、頭往前壓低 pressMs、停在低處吼 holdMs、站回去 riseMs；第 soundMs 播 sfx，最大聲的地方才對得上張口。
    // ring＝嘴邊擴散的霧圈：每 every 個 tick 一圈，life 個 tick 內從半徑 from 往外 reach px 散完，最濃 alpha
    roar: { windupMs: 300, pressMs: 150, holdMs: 1450, riseMs: 500, soundMs: 100, sfx: 'spider_intro' as FoeSfx, ring: { every: 8, life: 32, from: 60, reach: 1150, alpha: 0.3, color: 0xf1edff } },
    bite: { minRange: 250, range: 650, everyMs: 2500, windupMs: 600, lockMs: 400, lungeMs: 200, holdMs: 600, damage: 120, sfx: 'large_monster_dash' as FoeSfx },
    stomp: { warnSfx: 'spider_warn' as FoeSfx, minRange: 30, range: 500, everyMs: 6000, windupMs: 900, downMs: 200, holdMs: 800, damage: 250, area: { x: 10, y: -200, w: 440, h: 200 }, sfx: 'large_monster_impact' as FoeSfx, dust: { x: 405, width: 300 } },
    rain: { warnSfx: 'spider_warn' as FoeSfx, everyMs: 20_000, walkSpeed: 420, crouchMs: 700, leapMs: 500, lift: 1220, leapSfx: 'large_monster_dash' as FoeSfx, beats: 4, beatMs: 700, beatSfx: 'giant_slime_body_slam' as FoeSfx, warnMs: 600, dropFrom: 1000, dropSpeed: 1500, spiderDamage: 60, aimMs: 900, fallMs: 300, landMs: 1000, damage: 250, dustWidth: 900 },
  },
  /** 練習用的木樁：打不壞，HP 每次被打都補滿；只會晃 */
  dummy: { hp: 9999, armorHits: 0, breakMs: 0, breakStaggerMs: 0, swayMs: 500, swayDeg: 7 },
  ...FOREST,
};

export type EnemyKind = keyof typeof ENEMIES;
/** 頭目的名字與種類；不是頭目的沒有 */
export const bossOf = (kind: EnemyKind): { boss?: string; nature?: BossNature } => ENEMIES[kind] as object;
export const isBoss = (kind: EnemyKind) => 'boss' in ENEMIES[kind];

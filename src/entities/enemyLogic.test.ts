import { describe, expect, test } from 'vitest';
import { armored } from '../combat/armor';
import { multiHit, newAttack, singleHit, strike } from '../combat/attack';
import { MOVE_HIT } from '../combat/moves';
import type { ArtGroup } from '../data/manifest';
import { ENEMIES, ENEMY, SUPER_D, TICK_HZ, ticks } from '../data/tuning';
import { contact, dummySway, enemyHarmful, hurtEnemy, newEnemy, resetEnemy, skinOf, swingActive, tickEnemy } from './enemyLogic';
import { EnemyState, type EnemyLogic } from './enemyState';

const DEATH_TICKS = 40;

describe('小兵追擊', () => {
  test('主角在水平 600 px 內就朝主角走', () => {
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    expect(tickEnemy(g, 1000 + ENEMIES.grunt.chaseRange).vx).toBe(ENEMIES.grunt.speed);
    expect(g).toMatchObject({ state: EnemyState.Walk, facing: 1 });
    expect(tickEnemy(g, 500).vx).toBe(-ENEMIES.grunt.speed);
    expect(g.facing).toBe(-1);
  });

  test('超過 600 px 就待機', () => {
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    expect(tickEnemy(g, 1000 - ENEMIES.grunt.chaseRange - 1).vx).toBe(0);
    expect(g.state).toBe(EnemyState.Idle);
    tickEnemy(g, 1200);
    expect(tickEnemy(g, 1000 + ENEMIES.grunt.chaseRange + 1).vx).toBe(0);
    expect(g.state).toBe(EnemyState.Idle);
  });
});

describe('小兵受擊', () => {
  test('受擊硬直 300 ms，期間往擊退方向退 40 px，硬直中不造成碰撞傷害', () => {
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    hurtEnemy(g, 1);
    let moved = 0;
    let n = 0;
    while (g.state === EnemyState.Hurt) {
      expect(enemyHarmful(g)).toBe(false);
      moved += tickEnemy(g, 900).vx / TICK_HZ;
      n++;
    }
    expect(n).toBe(ticks(ENEMY.hurtMs));
    expect(moved).toBeCloseTo(ENEMY.knockback, 0);
    expect(enemyHarmful(g)).toBe(true);
  });

  test('HP 歸零進入待死亡，打它的攻擊都結束才播死亡動畫，播完就移除', () => {
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    const a = newAttack({ maxHits: 1, intervalTicks: Infinity, damage: ENEMIES.grunt.hp, mp: 5 });
    strike(a, g, 0);
    hurtEnemy(g, 1);
    expect(g.state).toBe(EnemyState.Dying);
    expect(enemyHarmful(g)).toBe(false);
    for (let i = 0; i < 60; i++) tickEnemy(g, 900);
    expect(g.state).toBe(EnemyState.Dying);
    a.ended = true;
    tickEnemy(g, 900);
    expect(g.state).toBe(EnemyState.Death);
    for (let i = 0; i < DEATH_TICKS; i++) tickEnemy(g, 900);
    expect(g.state).toBe(EnemyState.Gone);
  });
});

/** 和佔位圖一樣的格數：預備 2＋2、發射 1、收招 2＋2（20／5／20 tick） */
const GUNNER_ATTACK: ArtGroup = {
  canvas: [256, 256],
  fps: 12,
  loop: false,
  frames: [
    { file: 'attack_00', hold: 2, phase: 'startup' },
    { file: 'attack_01', hold: 2, phase: 'startup' },
    { file: 'attack_02', hold: 1, phase: 'active' },
    { file: 'attack_03', hold: 2, phase: 'recovery' },
    { file: 'attack_04', hold: 2, phase: 'recovery' },
  ],
};
const gunner = (x = 2000) => newEnemy('gunner', x, DEATH_TICKS, GUNNER_ATTACK);
/** 跑 n 個 tick（主角在 heroX 不動），回傳生成彈丸的 tick */
const shots = (e: EnemyLogic, heroX: number, n: number) => {
  const at: number[] = [];
  for (let t = 1; t <= n; t++) if (tickEnemy(e, heroX).shoot) at.push(t);
  return at;
};

describe('砲手', () => {
  test('主角在水平 900 px 內才射', () => {
    expect(shots(gunner(), 2000 - ENEMIES.gunner.range - 1, 600)).toEqual([]);
    expect(shots(gunner(), 2000 + ENEMIES.gunner.range - 1, 600).length).toBeGreaterThan(0);
  });

  test('進入射程 2 秒後開始射擊，發射格生成彈丸；之後每 2 秒一發', () => {
    const at = shots(gunner(), 1500, 600);
    const interval = ticks(ENEMIES.gunner.intervalMs);
    expect(at[0]).toBe(interval + 20);
    expect(at.slice(1).map((t, i) => t - at[i])).toEqual([interval, interval, interval]);
  });

  test('不動，面向主角那側', () => {
    const g = gunner();
    expect(tickEnemy(g, 2500).vx).toBe(0);
    expect(g.facing).toBe(1);
    expect(tickEnemy(g, 1500).vx).toBe(0);
    expect(g.facing).toBe(-1);
  });

  test('受擊中斷射擊，計時重來', () => {
    const g = gunner();
    const interval = ticks(ENEMIES.gunner.intervalMs);
    for (let t = 0; t < interval + 10; t++) tickEnemy(g, 1500);
    expect(g.state).toBe(EnemyState.Attack);
    hurtEnemy(g, 1);
    expect(g.state).toBe(EnemyState.Hurt);
    // 硬直 18 tick，之後重新數 2 秒才再出招
    const at = shots(g, 1500, 400);
    expect(at[0]).toBe(ticks(ENEMY.hurtMs) + interval + 20);
  });

  test('HP 歸零中止正在做的射擊', () => {
    const g = gunner();
    const interval = ticks(ENEMIES.gunner.intervalMs);
    for (let t = 0; t < interval + 10; t++) tickEnemy(g, 1500);
    strike(newAttack({ maxHits: 1, intervalTicks: Infinity, damage: ENEMIES.gunner.hp, mp: 5 }), g, 0);
    hurtEnemy(g, 1);
    expect(g.state).toBe(EnemyState.Dying);
    expect(shots(g, 1500, 200)).toEqual([]);
  });
});

/** 和佔位圖一樣的格數：預備 2＋2＋3、判定 1＋1、收招 2＋2（35／10／20 tick） */
const HEAVY_ATTACK: ArtGroup = {
  canvas: [320, 320],
  fps: 12,
  loop: false,
  frames: [
    { file: 'attack_00', hold: 2, phase: 'startup' },
    { file: 'attack_01', hold: 2, phase: 'startup' },
    { file: 'attack_02', hold: 3, phase: 'startup' },
    { file: 'attack_03', hold: 1, phase: 'active' },
    { file: 'attack_04', hold: 1, phase: 'active' },
    { file: 'attack_05', hold: 2, phase: 'recovery' },
    { file: 'attack_06', hold: 2, phase: 'recovery' },
  ],
};
const heavy = (x = 2000) => newEnemy('heavy', x, DEATH_TICKS, HEAVY_ATTACK);
const damage = (e: EnemyLogic, n: number, dir = 1) => {
  for (let i = 0; i < n; i++) {
    strike(newAttack({ maxHits: 1, intervalTicks: Infinity, damage: 10, mp: 5 }), e, i);
    hurtEnemy(e, dir, true);
  }
};

describe('重甲兵', () => {
  test('主角在水平 600 px 內就以 60 px/s 走近', () => {
    const h = heavy();
    expect(tickEnemy(h, 2000 - ENEMIES.heavy.chaseRange - 1).vx).toBe(0);
    expect(tickEnemy(h, 2000 - ENEMIES.heavy.chaseRange).vx).toBe(-ENEMIES.heavy.speed);
    expect(ENEMIES.heavy.speed).toBe(60);
  });

  test('主角在揮擊範圍內才揮；預備 600 ms 後才有判定，揮擊期間不動', () => {
    const h = heavy();
    expect(tickEnemy(h, 1900, false).vx).not.toBe(0);
    tickEnemy(h, 1900, true);
    expect(h.state).toBe(EnemyState.Attack);
    let t = 0;
    while (!swingActive(h)) {
      expect(tickEnemy(h, 1900, true).vx).toBe(0);
      t++;
    }
    // 預備 7 格＝35 tick（約 583 ms）
    expect(t).toBe(35);
  });

  test('揮完要距上次揮擊滿 3 秒才再揮', () => {
    const h = heavy();
    const starts: number[] = [];
    for (let t = 1; t <= 300; t++) {
      const before = h.state;
      tickEnemy(h, 1900, true);
      if (before !== EnemyState.Attack && h.state === EnemyState.Attack) starts.push(t);
    }
    expect(starts.slice(1).map((t, i) => t - starts[i])).toEqual([ticks(ENEMIES.heavy.swingEveryMs)]);
  });

  test('霸體：前 7 段照常扣血但不硬直、不擊退、揮擊不中斷；第 8 段破甲並照正常受擊', () => {
    const h = heavy();
    tickEnemy(h, 1900, true);
    damage(h, 7);
    expect(h.state).toBe(EnemyState.Attack);
    expect(h.hp).toBe(ENEMIES.heavy.hp - 70);
    damage(h, 1);
    expect(h.state).toBe(EnemyState.Hurt);
    expect(h.armor.broken).toBeGreaterThan(0);
  });

  test('破甲 2500 ms 內和小兵一樣會硬直；時間到霸體段數回滿', () => {
    const h = heavy();
    damage(h, 8);
    for (let i = 0; i < ticks(ENEMY.hurtMs); i++) tickEnemy(h, 0);
    damage(h, 1);
    expect(h.state).toBe(EnemyState.Hurt);
    for (let i = 0; i < ticks(ENEMIES.heavy.breakMs); i++) tickEnemy(h, 0);
    expect(armored(h.armor)).toBe(true);
    expect(h.armor.left).toBe(ENEMIES.heavy.armorHits);
  });

  test('命中但不計段（超過段數上限）的接觸，不計入霸體段數', () => {
    const h = heavy();
    for (let i = 0; i < 20; i++) hurtEnemy(h, 1, false);
    expect(h.armor.left).toBe(ENEMIES.heavy.armorHits);
    expect(h.state).toBe(EnemyState.Idle);
  });

  test('HP 歸零中止正在做的揮擊', () => {
    const h = heavy();
    tickEnemy(h, 1900, true);
    strike(newAttack({ maxHits: 1, intervalTicks: Infinity, damage: ENEMIES.heavy.hp, mp: 5 }), h, 0);
    hurtEnemy(h, 1, true);
    expect(h.state).toBe(EnemyState.Dying);
  });

  test('小兵與砲手沒有霸體，每次受擊都硬直', () => {
    for (const kind of ['grunt', 'gunner'] as const) {
      const e = newEnemy(kind, 1000, DEATH_TICKS);
      hurtEnemy(e, 1, true);
      expect(e.state).toBe(EnemyState.Hurt);
    }
  });
});

describe('擊退的距離跟著攻擊走', () => {
  /** 硬直到結束：退了多遠、硬直幾個 tick */
  const recoil = (e: EnemyLogic) => {
    let moved = 0;
    let n = 0;
    do {
      moved += tickEnemy(e, 900).vx / TICK_HZ;
      n++;
    } while (e.state === EnemyState.Hurt);
    return { moved, n };
  };
  const { knockback } = multiHit(SUPER_D.storm);

  test('暴風圈的擊退比其他攻擊短，也比它前進的速度慢；硬直一樣長', () => {
    expect(knockback).toBe(10);
    expect(knockback! / (ENEMY.hurtMs / 1000)).toBeLessThan(SUPER_D.storm.speed);
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    hurtEnemy(g, 1, true, knockback);
    const { moved, n } = recoil(g);
    expect(moved).toBeCloseTo(10, 0);
    expect(n).toBe(ticks(ENEMY.hurtMs));
  });

  test('接連被不同的攻擊打中，以最後一下的擊退為準', () => {
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    hurtEnemy(g, 1);
    tickEnemy(g, 900);
    hurtEnemy(g, 1, true, knockback);
    expect(recoil(g).moved).toBeCloseTo(10, 0);
    hurtEnemy(g, 1, true, knockback);
    tickEnemy(g, 900);
    hurtEnemy(g, 1);
    expect(recoil(g).moved).toBeCloseTo(ENEMY.knockback, 0);
  });

  test('靜止中被打：解除後用最後一下的擊退', () => {
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    tickEnemy(g, 900, false, true);
    hurtEnemy(g, 1);
    hurtEnemy(g, 1, true, knockback);
    expect(recoil(g).moved).toBeCloseTo(10, 0);
  });

  test('待死亡時也照打中牠那一下的擊退', () => {
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    strike(newAttack({ maxHits: 1, intervalTicks: Infinity, damage: ENEMIES.grunt.hp, mp: 5 }), g, 0);
    hurtEnemy(g, 1, true, knockback);
    let moved = 0;
    for (let t = 0; t < 60; t++) moved += tickEnemy(g, 900).vx / TICK_HZ;
    expect(moved).toBeCloseTo(10, 0);
  });
});

describe('打破霸體的硬直', () => {
  const { armorHits, breakMs, breakStaggerMs } = ENEMIES.heavy;
  const storm = multiHit(SUPER_D.storm).knockback;
  /** 打破霸體；最後一下的擊退是 knockback */
  const broken = (knockback?: number) => {
    const h = newEnemy('heavy', 1000, DEATH_TICKS);
    for (let i = 0; i < armorHits; i++) hurtEnemy(h, 1, true, knockback);
    return h;
  };
  /** 硬直到結束：退了多遠、硬直幾個 tick */
  const recoil = (e: EnemyLogic) => {
    let moved = 0;
    let n = 0;
    do {
      moved += tickEnemy(e, 3000).vx / TICK_HZ;
      n++;
    } while (e.state === EnemyState.Hurt);
    return { moved, n };
  };

  test('打破霸體的那一擊硬直 1200 ms，之後在破甲期間被打照一般的 300 ms', () => {
    const h = broken();
    expect(ticks(breakStaggerMs)).toBe(72);
    expect(recoil(h).n).toBe(72);
    expect(armored(h.armor)).toBe(false);
    hurtEnemy(h, 1);
    expect(recoil(h).n).toBe(ticks(ENEMY.hurtMs));
  });

  test('長硬直中再被打不會縮短：取剩下的和一般硬直中較長的', () => {
    for (const [left, want] of [[50, 50], [10, 18]]) {
      const h = broken();
      for (let t = 0; t < 72 - left; t++) tickEnemy(h, 3000);
      hurtEnemy(h, 1);
      expect(recoil(h).n).toBe(want);
    }
  });

  test('擊退的距離和一般受擊一樣，在前 300 ms 退完，之後站在原地', () => {
    expect(recoil(broken()).moved).toBeCloseTo(ENEMY.knockback, 0);
    expect(recoil(broken(storm)).moved).toBeCloseTo(storm!, 0);
    const h = broken();
    for (let t = 0; t < ticks(ENEMY.hurtMs); t++) tickEnemy(h, 3000);
    expect(tickEnemy(h, 3000).vx).toBe(0);
    expect(h.state).toBe(EnemyState.Hurt);
  });

  test('靜止中打破霸體、之後又被打：解除後照樣硬直 1200 ms', () => {
    const h = newEnemy('heavy', 1000, DEATH_TICKS);
    tickEnemy(h, 3000, false, true);
    for (let i = 0; i < armorHits + 3; i++) hurtEnemy(h, 1);
    expect(h.state).toBe(EnemyState.Idle);
    expect(recoil(h).n).toBe(72);
  });

  test('長硬直中被打倒：照一般受擊退完，打牠的攻擊都結束就能倒下', () => {
    const h = broken();
    const a = newAttack({ maxHits: 1, intervalTicks: Infinity, damage: ENEMIES.heavy.hp, mp: 5 });
    strike(a, h, 0);
    hurtEnemy(h, 1);
    let moved = 0;
    for (let t = 0; t < 60; t++) moved += tickEnemy(h, 3000).vx / TICK_HZ;
    expect(moved).toBeCloseTo(ENEMY.knockback, 0);
    expect(h.state).toBe(EnemyState.Dying);
    a.ended = true;
    tickEnemy(h, 3000);
    expect(h.state).toBe(EnemyState.Death);
  });

  test('霸體在打破後 breakMs 回滿，和硬直多久無關', () => {
    const h = broken();
    for (let t = 1; t < ticks(breakMs); t++) tickEnemy(h, 3000);
    expect(armored(h.armor)).toBe(false);
    tickEnemy(h, 3000);
    expect(armored(h.armor)).toBe(true);
    expect(h.armor.left).toBe(armorHits);
  });

  test('每種雜兵的破甲硬直都不比破甲時間長；有霸體的，不比一般硬直短', () => {
    for (const e of Object.values(ENEMIES)) {
      expect(e.breakStaggerMs).toBeLessThanOrEqual(e.breakMs);
      if (e.armorHits > 0) expect(e.breakStaggerMs).toBeGreaterThanOrEqual(ENEMY.hurtMs);
    }
  });
});

describe('必殺技的靜止', () => {
  test('靜止中邏輯不前進：不移動、砲手的射擊計時不走；解除後照常', () => {
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    expect(tickEnemy(g, 1100, false, true).vx).toBe(0);
    expect(g.state).toBe(EnemyState.Idle);
    expect(tickEnemy(g, 1100).vx).toBe(ENEMIES.grunt.speed);

    const gun = gunner();
    for (let t = 0; t < 60; t++) tickEnemy(gun, 1500);
    const timer = gun.timer;
    for (let t = 0; t < 600; t++) expect(tickEnemy(gun, 1500, false, true).shoot).toBeUndefined();
    expect(gun.timer).toBe(timer);
    // 解除後從停下的地方接著數：再過 2 秒減掉已經數過的時間就出招
    const at = shots(gun, 1500, 300);
    expect(at[0]).toBe(ticks(ENEMIES.gunner.intervalMs) - timer + 20);
  });

  test('靜止中被打：照算傷害、姿勢不變；解除後才硬直與擊退，被打幾次都只硬直一次', () => {
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    tickEnemy(g, 2000, false, true);
    const wave = newAttack({ maxHits: 5, intervalTicks: 1, damage: 10, mp: 1 });
    for (let t = 0; t < 3; t++) {
      expect(strike(wave, g, t * 2)).toEqual({ result: 'damage', mp: 1 });
      hurtEnemy(g, 1);
      tickEnemy(g, 2000, false, true);
    }
    expect(g.hp).toBe(ENEMIES.grunt.hp - 30);
    expect(g.state).toBe(EnemyState.Idle);
    let moved = 0;
    let n = 0;
    do {
      moved += tickEnemy(g, 2000).vx / TICK_HZ;
      n++;
    } while (g.state === EnemyState.Hurt);
    expect(n).toBe(ticks(ENEMY.hurtMs));
    expect(moved).toBeCloseTo(ENEMY.knockback, 0);
  });

  test('靜止中 HP 歸零：解除後才開始死亡流程', () => {
    const g = newEnemy('grunt', 1000, DEATH_TICKS);
    tickEnemy(g, 2000, false, true);
    const a = newAttack({ maxHits: 1, intervalTicks: Infinity, damage: ENEMIES.grunt.hp, mp: 5 });
    strike(a, g, 0);
    hurtEnemy(g, 1);
    a.ended = true;
    for (let t = 0; t < 100; t++) tickEnemy(g, 2000, false, true);
    expect(g.hp).toBe(0);
    expect(g.state).toBe(EnemyState.Idle);
    tickEnemy(g, 2000);
    expect(g.state).toBe(EnemyState.Death);
  });

  test('靜止期間破甲時間不減少，解除靜止後才繼續倒數', () => {
    const h = newEnemy('heavy', 1000, DEATH_TICKS);
    for (let i = 0; i < ENEMIES.heavy.armorHits; i++) hurtEnemy(h, 1);
    const breakTicks = ticks(ENEMIES.heavy.breakMs);
    expect(h.armor.broken).toBe(breakTicks);
    for (let t = 0; t < 300; t++) tickEnemy(h, 3000, false, true);
    expect(h.armor.broken).toBe(breakTicks);
    tickEnemy(h, 3000);
    expect(h.armor.broken).toBe(breakTicks - 1);
  });
});

describe('異空擬體', () => {
  const mimicOf = (kind: 'slime' | 'horned_rabbit') => {
    const e = newEnemy(kind, 1000, DEATH_TICKS);
    e.mimic = true;
    return e;
  };

  test('史萊姆擬體被 X1 打中一次就倒，回 5 MP', () => {
    const e = mimicOf('slime');
    expect(strike(newAttack(MOVE_HIT.x1.spec), e, 0)).toEqual({ result: 'damage', mp: 5 });
    expect(e.hp).toBe(0);
  });

  test('HP 讀原版的數值', () => {
    expect(mimicOf('horned_rabbit').hp).toBe(ENEMIES.horned_rabbit.hp);
  });

  test('倒下時直接離場，不播原版的死亡動作；原版照播', () => {
    for (const [e, state] of [[mimicOf('slime'), EnemyState.Gone], [newEnemy('slime', 1000, DEATH_TICKS), EnemyState.Death]] as const) {
      const a = newAttack(MOVE_HIT.x1.spec);
      strike(a, e, 0);
      hurtEnemy(e, 1);
      tickEnemy(e, 900);
      expect(e.state).toBe(EnemyState.Dying);
      a.ended = true;
      tickEnemy(e, 900);
      expect(e.state).toBe(state);
    }
  });

  test('用紅黑色的那組圖，原版用自己的', () => {
    expect(skinOf(mimicOf('slime'))).toBe('void_slime');
    expect(skinOf(newEnemy('slime', 1000, DEATH_TICKS))).toBe('slime');
  });
});

describe('練習用的木樁', () => {
  test('怎麼打都不會倒：HP 每次補滿，不硬直、不後退、碰到不受傷', () => {
    const d = newEnemy('dummy', 3050, DEATH_TICKS);
    for (let t = 0; t < 2000; t++) {
      if (t % 5 === 0) {
        const a = newAttack({ maxHits: 1, intervalTicks: Infinity, damage: 400, mp: 5 });
        expect(strike(a, d, t)).toEqual({ result: 'damage', mp: 5 });
        hurtEnemy(d, 1);
      }
      expect(tickEnemy(d, 3000).vx).toBe(0);
      expect(d).toMatchObject({ state: EnemyState.Idle, hp: ENEMIES.dummy.hp, dying: false });
      expect([enemyHarmful(d), contact(d)]).toEqual([false, null]);
    }
    // 打過它的招式不會一直累積
    expect(d.hitBy.size).toBe(0);
  });

  test('被打會往打的方向晃一下，慢慢停下來；靜止中不動', () => {
    const d = newEnemy('dummy', 3050, DEATH_TICKS);
    expect(dummySway(d)).toBe(0);
    hurtEnemy(d, -1);
    tickEnemy(d, 3000, false, true);
    expect(dummySway(d)).toBeCloseTo(0);
    const sway: number[] = [];
    for (let t = 0; t < 60; t++) {
      tickEnemy(d, 3000);
      sway.push(dummySway(d));
    }
    expect(sway[3]).toBeLessThan(-1);
    expect(Math.max(...sway)).toBeGreaterThan(1);
    expect(sway.at(-1)).toBeCloseTo(0);
  });

  test('連續被打：接著晃，不會每次都從正中間重來', () => {
    const d = newEnemy('dummy', 3050, DEATH_TICKS);
    let most = 0;
    for (let t = 0; t < 60; t++) {
      if (t % 4 === 0) hurtEnemy(d, t % 8 ? 1 : -1);
      tickEnemy(d, 3000);
      most = Math.max(most, Math.abs(dummySway(d)));
    }
    expect(most).toBeGreaterThan(5);
  });
});

describe('回到原點', () => {
  test('追到一半、出招中、硬直中都一樣：位置、面向、冷卻重來，剩下的 HP 與打過牠的攻擊不變', () => {
    const s = newEnemy('slime', 1000, DEATH_TICKS);
    const same = s;
    const hit = newAttack(singleHit({ damage: 10, mp: 0 }));
    strike(hit, s, 0);
    const { hp } = s;
    hurtEnemy(s, 1);
    Object.assign(s, { x: 1700, y: 600, floor: 800, cool: s.cool.map(() => 77), wake: 9, pendingHurt: { vx: 5, ticks: 5 } });
    resetEnemy(s, { x: 1000, facing: -1 });
    expect(s).toBe(same);
    expect(s).toMatchObject({ hp, x: 1000, y: 800, floor: 800, facing: -1, state: EnemyState.Idle, move: null, wake: 0, knockTicks: 0, pendingHurt: null });
    expect(s.cool).toEqual(newEnemy('slime', 0, 0).cool);
    expect(s.hitBy.has(hit)).toBe(true);
  });
});

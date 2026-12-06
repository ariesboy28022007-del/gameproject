// Static level data: biome themes, the three solo maps and the actor factory.
export const WORLD = { width: 1500, height: 3050, startY: 2760, goalY: 360 };
export const THEMES = [
  {
    name: 'Изумрудные руины',
    sky: ['#122c3b', '#648d88', '#e5d9ab'],
    mountains: ['#467579', '#30575e', '#203e45'],
    stone: '#334d4e',
    edge: '#9bbc77',
    grass: '#a6c782',
    accent: '#d9ed96',
    fog: '#98bdac',
  },
  {
    name: 'Ледяной предел',
    sky: ['#152344', '#758caa', '#ccdce2'],
    mountains: ['#6f8da8', '#405f82', '#29425e'],
    stone: '#405d76',
    edge: '#bbe5ea',
    grass: '#d7f1ef',
    accent: '#c7f7fa',
    fog: '#afc8e1',
  },
  {
    name: 'Пепельная цитадель',
    sky: ['#291d36', '#925960', '#dfab81'],
    mountains: ['#8c646e', '#684a60', '#382f43'],
    stone: '#51404c',
    edge: '#c77d69',
    grass: '#da9a73',
    accent: '#ffd399',
    fog: '#cb9a92',
  },
];
export function createLevel(theme = 0) {
  const platforms = [
    { x: 90, y: 2760, w: 620, h: 62 },
    { x: 310, y: 2460, w: 165, h: 270, tunnel: true },
  ];
  const routes = [
    [
      [750, 2640, 230],
      [1050, 2520, 230],
      [850, 2400, 230],
      [560, 2280, 230],
      [270, 2160, 230],
      [90, 2040, 230],
      [370, 1920, 230],
      [660, 1800, 230],
      [960, 1680, 230],
      [1160, 1560, 230],
      [880, 1440, 230],
      [590, 1320, 230],
      [300, 1200, 230],
      [110, 1080, 230],
      [380, 960, 230],
      [680, 840, 230],
      [980, 720, 230],
      [1150, 600, 230],
      [870, 480, 230],
      [580, 360, 330],
    ],
    [
      [760, 2640, 270],
      [1080, 2500, 250],
      [790, 2360, 210],
      [480, 2240, 250],
      [170, 2100, 240],
      [70, 1950, 230],
      [360, 1820, 260],
      [690, 1680, 230],
      [1020, 1540, 240],
      [1150, 1400, 220],
      [830, 1270, 250],
      [520, 1130, 230],
      [220, 990, 250],
      [70, 850, 240],
      [360, 720, 260],
      [690, 590, 240],
      [990, 460, 260],
      [700, 320, 330],
    ],
    [
      [740, 2650, 300],
      [1050, 2540, 260],
      [810, 2410, 280],
      [510, 2310, 290],
      [180, 2190, 280],
      [430, 2050, 250],
      [730, 1920, 290],
      [1050, 1800, 280],
      [800, 1660, 280],
      [480, 1550, 280],
      [150, 1420, 270],
      [400, 1280, 260],
      [700, 1160, 280],
      [1020, 1030, 280],
      [780, 890, 270],
      [470, 780, 290],
      [150, 650, 280],
      [450, 520, 280],
      [760, 380, 350],
    ],
  ];
  routes[theme].forEach(([x, y, w], i) =>
    platforms.push({
      x,
      y,
      w,
      h: theme === 2 ? 46 : 32,
      baseX: x,
      moving: (theme === 0 ? [7, 14] : theme === 1 ? [5, 12] : [6, 11]).includes(i),
      ice: theme === 1 && i % 3 !== 0,
    }),
  );
  if (theme === 0) {
    // Broad upper terraces turn left, leaving the entire right side empty below the tower.
    [520, 420, 320, 220, 120, 60, 40].forEach((x, i) =>
      Object.assign(platforms[15 + i], { x, baseX: x, w: 350, moving: false }),
    );
  }
  const chest = (index, weapon) => {
    const p = platforms[index];
    return { x: p.x + p.w * 0.65, y: p.y - 24, weapon, open: false };
  };
  const chests = [
    { x: 555, y: 2736, weapon: 'sword', open: false },
    chest(theme === 1 ? 4 : 5, 'bow'),
    chest(12, 'heal'),
  ];
  const spikes = (theme === 0 ? [7, 13, 19] : theme === 1 ? [6, 10, 16] : [4, 9, 16]).map(i => ({
    x: platforms[i].x + platforms[i].w - 66,
    y: platforms[i].y - 18,
    w: 48,
    h: 18,
  }));
  const saws =
    theme === 0
      ? [
          { x: 800, y: 2000, baseX: 800, r: 20 },
          { x: 500, y: 1040, baseX: 500, r: 22 },
        ]
      : theme === 2
        ? [{ x: 950, y: 1730, baseX: 950, r: 25 }]
        : [];
  const winds =
    theme === 1
      ? [
          { x: 250, y: 1700, w: 850, h: 360, force: 100 },
          { x: 180, y: 600, w: 900, h: 340, force: -110 },
        ]
      : [];
  const flames =
    theme === 2
      ? [5, 10, 15, 18].map((index, j) => {
          const p = platforms[index];
          return {
            x: p.x + 70,
            y: p.y - 90,
            w: 40,
            h: 90,
            phase: j * 0.8,
            active: false,
            warning: false,
          };
        })
      : [];
  const icicles =
    theme === 1
      ? [4, 8, 13, 17].map(index => {
          const p = platforms[index];
          return {
            x: p.x + 100,
            y: p.y - 250,
            originY: p.y - 250,
            endY: p.y - 20,
            vy: 0,
            cooldown: 1,
            falling: false,
          };
        })
      : [];
  const homes = theme === 0 ? [10, 19] : theme === 1 ? [4, 9, 13, 18] : [4, 7, 10, 14, 18];
  const bots = homes.map((home, j) => ({
    ...actor(platforms[home].x + 100, platforms[home].y - 48),
    id: j + 1,
    home,
    color:
      theme === 1
        ? '#a8e5ff'
        : theme === 2
          ? '#ef9471'
          : ['#d9a080', '#a8a6d8', '#d69491', '#c4b77e'][j],
    brain: j,
    role: theme === 1 && j % 2 === 0 ? 'archer' : theme === 2 ? 'guard' : 'fighter',
    respawn: 0,
  }));
  const trees = [],
    underIce = [],
    anchors = [],
    towerVines = [];
  let arena = null,
    vinePickup = null,
    iceCrawl = null;
  if (theme === 0) {
    for (const home of [5, 14]) {
      const platform = platforms[home];
      trees.push({ x: platform.x + 75, y: platform.y, home });
      bots.push({
        ...actor(platform.x + 75, platform.y - 22),
        w: 42,
        h: 22,
        hp: 75,
        maxHp: 75,
        dormant: true,
        emerging: 0,
        kind: 'snake',
        home,
        id: 50 + home,
        role: 'snake',
        color: '#9acb79',
        permanent: true,
        windup: 0,
        respawn: 0,
      });
    }
  }
  if (theme === 0) {
    vinePickup = { x: platforms[5].x + 45, y: platforms[5].y - 22, taken: false };
    anchors.push({ x: 850, y: -220 });
    const tower = platforms.push({ x: 1320, y: 120, w: 170, h: 550, tower: true }) - 1;
    towerVines.push({ x: 1307, top: 120, bottom: 620, exitX: 1325 });
    bots.push({
      ...actor(1400, 72),
      id: 250,
      home: tower,
      role: 'guard',
      brain: 0,
      color: '#a7b897',
      permanent: true,
      towerGuard: true,
    });
    platforms.push(
      { x: 990, y: -10, w: 240, h: 32, towerExit: true, disabled: true },
      { x: 700, y: -140, w: 280, h: 32, towerExit: true, disabled: true },
    );
  }
  if (theme === 1) {
    platforms[18].noUnderIce = true; // Clear only the guard's approach island before the pickaxe shaft.
    chests.push({ x: 815, y: 296, weapon: 'pickaxe', open: false });
    platforms.push(
      { x: 740, y: -530, w: 40, h: 730, climb: true },
      { x: 940, y: -530, w: 40, h: 730, climb: true },
    );
    for (const [x, y, w] of [
      [990, -510, 240],
      [690, -650, 240],
      [380, -790, 240],
      [100, -920, 240],
      [380, -1060, 250],
      [690, -1200, 270],
    ])
      platforms.push({ x, y, w, h: 32, ice: true });
    for (const [index, platform] of platforms.entries())
      if (platform.ice && !platform.noUnderIce)
        for (let k = 10; k < platform.w; k += 35)
          underIce.push({ platform: index, offset: k, w: 14, h: 24 });
  }
  if (theme === 2) {
    const oldTop = platforms.length - 1;
    const floor = platforms.push({ x: 720, y: 500, w: 540, h: 40, arenaFloor: true }) - 1;
    const sand = platforms.push({ x: 820, y: 250, w: 280, h: 28, sand: true }) - 1;
    const barrier = [];
    for (const rect of [
      { x: 690, y: -100, w: 30, h: 640 },
      { x: 1260, y: -100, w: 30, h: 640 },
      { x: 690, y: -100, w: 600, h: 30 },
    ])
      barrier.push(platforms.push({ ...rect, disabled: true, arenaWall: true }) - 1);
    const exits = [];
    for (const [x, y] of [
      [990, 360],
      [770, 220],
      [990, 80],
      [770, -60],
    ])
      exits.push(platforms.push({ x, y, w: 190, h: 28, disabled: true, exit: true }) - 1);
    const guards = [];
    for (let i = 0; i < 3; i++) {
      const guard = {
        ...actor(780 + i * 170, 452),
        hp: 60,
        id: 100 + i,
        home: floor,
        role: 'guard',
        brain: i,
        color: '#ddad75',
        permanent: true,
        dormant: true,
        arenaGuard: true,
        respawn: 0,
      };
      bots.push(guard);
      guards.push(guard);
    }
    arena = { lives: 3, state: 'waiting', sand, floor, barrier, exits, guards, oldTop, timer: 0 };
    platforms.push({ x: 460, y: -190, w: 250, h: 32 }, { x: 700, y: -330, w: 300, h: 32 });
  }
  const top = platforms.at(-1);
  if (theme === 1) {
    const floor = platforms[12];
    iceCrawl = { x: floor.x + 45, y: floor.y - 49, w: 155, h: 17 };
    platforms.push({
      x: iceCrawl.x,
      y: floor.y - 320,
      w: 155,
      h: 271,
      tunnel: true,
      crawlCeiling: true,
    });
  }

  return {
    anchors,
    towerVines,
    vinePickup,
    iceCrawl,
    platforms,
    chests,
    spikes,
    saws,
    bots,
    winds,
    flames,
    icicles,
    trees,
    underIce,
    arena,
    goal: { x: top.x + top.w / 2, y: top.y - 70, w: 40, h: 70 },
    theme,
    summit: top.y,
  };
}
export function actor(x = 175, y = 2712) {
  return {
    x,
    y,
    w: 26,
    h: 48,
    vx: 0,
    vy: 0,
    dir: 1,
    hp: 100,
    ground: false,
    coyote: 0,
    buffer: 0,
    inv: 0,
    cooldown: 0,
    swing: 0,
    walk: 0,
    weapon: 'fist',
    sword: false,
    bow: false,
    pickaxe: false,
    kb: 0,
    wallSide: 0,
    lastWall: 0,
    poisonTime: 0,
    poisonTick: 0,
    vine: false,
    rope: null,
    climbing: null,
    towerAccess: false,
  };
}

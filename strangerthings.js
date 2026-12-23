// ============================================================
// Stranger Things fan mod for Sandboxels - v2
// Everything is in the "stranger things" category.
// Quick start: draw a wall floor, then place one "hawkins_battle" pixel above it.
// The battle comes in 5 waves, ending with the bosses.
// ============================================================
(function () {

// ---------------- SETTINGS (tweak me!) ----------------
var S = {
    hpScale: 1,          // multiply everyone's health
    damageScale: 1,      // multiply all damage
    maxMonsters: 12,     // gates stop spawning above this
    maxGates: 2,         // Vecna can't open more than this
    gateSpawnTime: 260,  // ticks between monsters from a gate
    curseTime: 100,      // ticks before Vecna's curse kills
    vineReach: 6,        // how far vines creep from their source
    maxGlow: 45,         // small sparkles allowed on screen (big moves always show)
    heroHeal: 0.2        // how much health heroes get back between waves
};

var CAT = "stranger things";
var STILL = ["XX|XX|XX", "XX|XX|XX", "XX|XX|XX"];
var AROUND = [[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
var HOT = { fire:1, lava:1, magma:1, plasma:1, cold_fire:1 };
var DEFS = {};           // every character, filled by addChar
var holders = new WeakMap(); // who is lifting whom
var minds = new WeakMap(); // who each character is currently targeting

// ---------------- small helpers ----------------
function chance(n) { return Math.random() < n; }
function rnd(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
function at(x, y) { return outOfBounds(x, y) ? undefined : pixelMap[x][y]; }
function free(x, y) { return !outOfBounds(x, y) && isEmpty(x, y); }
function dist(a, b) { var x = a.x - b.x, y = a.y - b.y; return Math.sqrt(x*x + y*y); }
function make(el, x, y) {
    var q = at(x, y);
    if (q && q.element === "st_fx" && el !== "st_fx") { deletePixel(x, y); } // glow never blocks anything
    if (!free(x, y)) { return null; }
    createPixel(el, x, y);
    return at(x, y) || null;
}
// Things you can walk or shoot through
function soft(p) {
    if (p.element === "st_fx" || p.element === "st_shot") { return true; }
    var s = elements[p.element].state;
    return s === "gas" || s === "liquid";
}

// ---------------- glow effects ----------------
var GLOW = {
    psychic: ["rgb(255,255,255)","rgb(190,220,255)","rgb(140,180,255)"],
    red:     ["rgb(255,40,40)","rgb(190,10,20)","rgb(255,110,80)"],
    fire:    ["rgb(255,140,20)","rgb(255,200,60)","rgb(255,80,10)"],
    music:   ["rgb(255,60,200)","rgb(80,230,255)","rgb(255,240,90)"],
    shadow:  ["rgb(120,80,190)","rgb(80,55,140)","rgb(60,40,105)"],
    hit:     ["rgb(255,255,255)","rgb(255,210,160)"],
    heal:    ["rgb(130,255,150)","rgb(210,255,210)"]
};
var glows = 0; // sparkles on screen, recounted every tick
function glow(kind, x, y, life, big) {
    if (!big && glows > S.maxGlow) { return; }
    var p = make("st_fx", Math.round(x), Math.round(y));
    if (p) { p.color = pick(GLOW[kind]); p.stLife = p.stFull = life || 6; glows++; }
}
function burst(kind, x, y, r, n) {
    n = Math.ceil(n / 2);
    for (var i = 0; i < n; i++) { glow(kind, x + rnd(-r, r), y + rnd(-r, r), rnd(4, 9)); }
}
function beam(kind, a, b, life) { // solid glowing line
    var n = Math.ceil(dist(a, b));
    for (var i = 1; i < n; i++) { glow(kind, a.x + (b.x-a.x)*i/n, a.y + (b.y-a.y)*i/n, life || 4, true); }
}
function bolt(kind, x, y) { // jagged lightning from the sky down to x, y
    var cx = x + rnd(-8, 8), cy = 1;
    while (cy < y) {
        var ny = Math.min(y, cy + rnd(4, 8)), nx = ny >= y ? x : cx + Math.round((x - cx) * 0.3) + rnd(-4, 4);
        beam(kind, { x: cx, y: cy - 1 }, { x: nx, y: ny }, 7);
        cx = nx; cy = ny;
    }
}
var waves = []; // expanding shockwaves
function wave(kind, x, y, max, speed) { waves.push({ kind: kind, x: x, y: y, r: 1, max: max, speed: speed || 1 }); }
runEveryTick(function () {
    glows = 0;
    for (var i = 0; i < currentPixels.length; i++) { if (currentPixels[i].element === "st_fx" && !currentPixels[i].del) { glows++; } }
    waves = waves.filter(function (w) {
        for (var a = 0; a < 6.28; a += 0.9 / w.r) { glow(w.kind, w.x + Math.cos(a)*w.r, w.y + Math.sin(a)*w.r, 3, true); }
        w.r += w.speed;
        return w.r <= w.max;
    });
    director();
});
elements.st_fx = {
    name: "glow", color: "#ffffff", behavior: STILL, category: CAT, state: "gas", density: 0.01, glow: true,
    hidden: true, excludeRandom: true, movable: true,
    tick: function (p) {
        p.stLife = (p.stLife === undefined ? 6 : p.stLife) - 1;
        if (p.stLife <= 0) { deletePixel(p.x, p.y); return; }
        p.alpha = Math.max(0.15, p.stLife / (p.stFull || 6)); // fade out smoothly
    }
};

// ---------------- roster: scanned once per tick, shared by everyone ----------------
var cache = { tick: -1, list: [], gates: [], evil: 0, hive: false };
function roster() {
    if (cache.tick === pixelTicks) { return cache; }
    cache = { tick: pixelTicks, list: [], gates: [], evil: 0, hive: false };
    for (var i = 0; i < currentPixels.length; i++) {
        var p = currentPixels[i];
        if (p.del) { continue; }
        var d = DEFS[p.element];
        if (d) {
            cache.list.push(p);
            if (d.side === "evil") { cache.evil++; }
            if (d.boss) { cache.hive = true; }
        }
        else if (p.element === "body" && !p.dead) { cache.list.push(p); }
        else if (p.element === "st_gate") { cache.gates.push(p); cache.hive = true; }
        else if (p.element === "upside_down") { cache.hive = true; }
    }
    return cache;
}
function side(p) {
    if (DEFS[p.element]) { return DEFS[p.element].side; }
    return p.element === "body" ? "civ" : null;
}
function enemies(a, b) { // a, b are side names
    if (!a || !b || a === b) { return false; }
    if (a === "evil" || b === "evil") { return true; }
    return a !== "civ" && b !== "civ"; // soldiers vs heroes; nobody hunts civilians but monsters
}
function nearest(p, range, test) {
    var best = null, bd = range, list = roster().list;
    for (var i = 0; i < list.length; i++) {
        var q = list[i];
        if (q === p || q.del) { continue; }
        var d = dist(p, q);
        if (d <= bd && test(q)) { bd = d; best = q; }
    }
    return best;
}
function within(p, range, test) {
    return roster().list.filter(function (q) { return q !== p && !q.del && dist(p, q) <= range && test(q); });
}
function foeOf(p) { var s = side(p); return function (q) { return enemies(s, side(q)); }; }
function friendOf(p) { var s = side(p); return function (q) { return side(q) === s; }; }
// Clear line between two characters?
function sees(a, b) {
    var n = Math.ceil(dist(a, b));
    for (var i = 1; i < n; i++) {
        var q = at(Math.round(a.x + (b.x-a.x)*i/n), Math.round(a.y + (b.y-a.y)*i/n));
        if (q && !soft(q) && !bodyOf(q)) { return false; }
    }
    return true;
}
// Turn a head or body pixel into its owner's body pixel
function bodyOf(p) {
    if (!p) { return null; }
    if (DEFS[p.element] || p.element === "body") { return p; }
    var q = at(p.x, p.y + 1);
    if (p.element === "head") { return q && q.element === "body" ? q : null; }
    if (elements[p.element].stOwner) { return q && q.element === elements[p.element].stOwner ? q : null; }
    return null;
}
function headOf(p) {
    var q = at(p.x, p.y - 1);
    return q && (q.element === p.element + "_head" || (p.element === "body" && q.element === "head")) ? q : null;
}

// ---------------- damage ----------------
function become(p, el) { // transform a whole character into something else
    var h = headOf(p);
    if (h) { deletePixel(h.x, h.y); }
    if (p._r !== undefined) { removeFromRelation(p); }
    minds.delete(p);
    delete p.stName;
    changePixel(p, el);
}
function kill(p) {
    var d = DEFS[p.element];
    if (d && d.onDeath) { d.onDeath(p); }
    if (p.del) { return; }
    var h = headOf(p);
    burst(d && d.side === "evil" ? "shadow" : "red", p.x, p.y - 1, 1, 8); // a puff, no pile of leftovers
    if (h) { deletePixel(h.x, h.y); }
    deletePixel(p.x, p.y);
}
// Returns true if p was a character
function hurt(p, dmg, type, from) {
    p = bodyOf(p);
    if (!p || p.del) { return false; }
    var d = DEFS[p.element];
    dmg *= S.damageScale;
    if (from && from.stBuff > pixelTicks) { dmg *= 1.4; }
    if (!d) { if (chance(dmg / 20)) { kill(p); } return true; } // ordinary people
    if (p.stName !== p.element) { setup(p, d); }
    if (type === "fire") { dmg *= d.fireWeak || 1; }
    p.stHp -= dmg;
    if (chance(0.4)) { glow("hit", p.x + pick([-1, 1]), p.y - rnd(0, 1), 3); }
    if (p.stHp <= 0) { kill(p); }
    return true;
}
function heal(p, n) {
    if (p.stHp === undefined || p.stHp >= p.stMax) { return; }
    p.stHp = Math.min(p.stMax, p.stHp + n);
    glow("heal", p.x + rnd(-1, 1), p.y - 2, 5);
}
function stun(p, n) { p.stStun = Math.max(p.stStun || 0, pixelTicks + n); }
function fling(p, dx, dy, n) { if (DEFS[p.element] && !DEFS[p.element].boss) { p.stFling = [Math.sign(dx) || pick([-1, 1]), dy, n]; } }
function blast(x, y, r, dmg, type, from, spare) { // spare = side that takes no damage
    var list = roster().list.slice();
    for (var i = 0; i < list.length; i++) {
        if (list[i].del || side(list[i]) === spare) { continue; }
        var d = dist({ x: x, y: y }, list[i]);
        if (d <= r) { hurt(list[i], dmg * (1 - d / (r * 2)), type, from); }
    }
}

// ---------------- movement (head + body move as one) ----------------
function step(p, x, y) {
    var q = at(x, y);
    if (!q) { movePixel(p, x, y); }
    else if (q.element === "st_fx") { deletePixel(x, y); movePixel(p, x, y); }
    else { swapPixels(p, q); }
}
function move(p, dx, dy) {
    if (!dx && !dy) { return false; }
    var h = headOf(p), parts = h ? [p, h] : [p];
    for (var i = 0; i < parts.length; i++) {
        var x = parts[i].x + dx, y = parts[i].y + dy;
        if (outOfBounds(x, y)) { return false; }
        var q = pixelMap[x][y];
        if (q && q !== p && q !== h && !soft(q)) { return false; }
    }
    if (dy < 0) { parts.reverse(); }
    for (var j = 0; j < parts.length; j++) { step(parts[j], parts[j].x + dx, parts[j].y + dy); }
    return true;
}
function walk(p, dir) {
    if (!dir) { return; }
    if (!move(p, dir, 0) && !move(p, dir, -1)) { // climb ledges up to 2 high
        if (move(p, 0, -1) && !move(p, dir, -1)) { move(p, 0, 1); }
    }
}
function fall(p) { // true while airborne
    if (move(p, 0, 1)) { return true; }
    var below = at(p.x, p.y + 1);
    if (below && bodyOf(below)) { move(p, pick([-1, 1]), 0); } // don't stand on people
    return false;
}

// ---------------- projectiles: one element, many kinds ----------------
var SHOTS = {
    rock:    { color: "rgb(150,140,130)", speed: 2, dmg: 9 },
    bullet:  { color: "rgb(255,230,130)", speed: 4, dmg: 11 },
    pellet:  { color: "rgb(255,210,100)", speed: 3, dmg: 7 },
    flame:   { color: "rgb(255,130,20)", speed: 2, dmg: 4, type: "fire", life: 9, trail: "fire",
               hit: function (s) { if (chance(0.05)) { make("fire", s.x, s.y); } } },
    molotov: { color: "rgb(90,200,90)", speed: 1, dmg: 6, type: "fire", trail: "fire", boom: true,
               hit: function (s) {
                   blast(s.x, s.y, 5, 14, "fire", null, s.stSide);
                   wave("fire", s.x, s.y, 6);
                   for (var i = 0; i < 4; i++) { make("fire", s.x + rnd(-3, 3), s.y + rnd(-2, 1)); }
               } },
    note:    { color: "rgb(255,60,200)", speed: 1, dmg: 7, trail: "music",
               hit: function (s, t) { if (t) { stun(t, 25); } } },
    vine:    { color: "rgb(90,25,35)", speed: 2, dmg: 9, trail: "red",
               hit: function (s, t) { if (t) { stun(t, 20); } } }
};
function shoot(p, t, kind, spread) {
    var ox = p.x, oy = p.y - (headOf(p) ? 1 : 0);
    var a = Math.atan2(t.y - oy, t.x - ox) + (Math.random() - 0.5) * (spread || 0);
    var x = Math.round(ox + Math.cos(a) * 1.5), y = Math.round(oy + Math.sin(a) * 1.5);
    var s = make("st_shot", x, y);
    if (!s) { return; }
    s.stKind = kind; s.stSide = side(p); s.stA = a; s.stX = x; s.stY = y;
    s.stLife = SHOTS[kind].life || 30;
    s.stBuff = p.stBuff || 0;
    s.color = SHOTS[kind].color;
}
elements.st_shot = {
    name: "projectile", color: "#ffe682", behavior: STILL, category: CAT, state: "solid", density: 5000,
    hidden: true, excludeRandom: true, movable: true,
    tick: function (s) {
        var k = SHOTS[s.stKind];
        if (!k || s.stLife-- <= 0) { deletePixel(s.x, s.y); return; }
        for (var i = 0; i < k.speed; i++) {
            s.stX += Math.cos(s.stA); s.stY += Math.sin(s.stA);
            var x = Math.round(s.stX), y = Math.round(s.stY);
            if (x === s.x && y === s.y) { continue; }
            if (outOfBounds(x, y)) { deletePixel(s.x, s.y); return; }
            var q = pixelMap[x][y];
            if (!q || q.element === "st_fx") {
                var ox = s.x, oy = s.y;
                step(s, x, y);
                if (k.trail) { glow(k.trail, ox, oy, 4); }
                continue;
            }
            var b = bodyOf(q);
            if (b && !enemies(s.stSide, side(b))) { continue; } // passes friends
            if (!b && soft(q)) { continue; }
            if (b) { hurt(b, k.dmg, k.type, s); }
            if (k.hit) { k.hit(s, b && !b.del && DEFS[b.element] ? b : null); }
            if (!s.del) { deletePixel(s.x, s.y); }
            return;
        }
    }
};

// ============================================================
// CHARACTER FACTORY
// ============================================================
function setup(p, d) {
    p.stName = p.element;
    p.stMax = p.stHp = Math.round(d.hp * S.hpScale);
    p.stCd = {};
    p.stSpot = rnd(0, 7); // everyone likes a slightly different distance, so they spread out
    ["stHead","stNoHead","stStun","stFling","stCurse","stBuff","stHold","stSlam"].forEach(function (k) { delete p[k]; });
}
// Cooldown: true (and restarts) when the ability is ready
function ready(p, key, ticks) {
    if (p.stCd[key] > pixelTicks && p.stCd[key] - pixelTicks <= ticks * 1.3) { return false; }
    p.stCd[key] = pixelTicks + Math.round(ticks * (0.8 + Math.random() * 0.4));
    return true;
}

function charTick(p) {
    var d = DEFS[p.element];
    if (p.stName !== p.element) { setup(p, d); }

    // --- head: grows once, losing it is fatal ---
    if (d.head) {
        if (headOf(p)) { p.stHead = true; p.stNoHead = 0; }
        else {
            var above = at(p.x, p.y - 1);
            if (above && above.element === "st_fx") { deletePixel(p.x, p.y - 1); }
            if (!p.stHead) { make(p.element + "_head", p.x, p.y - 1); }
            else if (++p.stNoHead > 10) { kill(p); return; }
        }
    }

    // --- fire hurts, monsters most of all ---
    if (pixelTicks % 5 === 0) {
        for (var i = 0; i < 8; i++) {
            var n = at(p.x + AROUND[i][0], p.y + AROUND[i][1]);
            if (n && HOT[n.element]) { hurt(p, 2, "fire"); break; }
        }
        if (p.del || DEFS[p.element] !== d) { return; }
    }

    // --- being thrown ---
    if (p.stFling) {
        var f = p.stFling;
        var ok = move(p, f[0], f[1]) && move(p, f[0], 0);
        if (--f[2] <= 0 || !ok) { delete p.stFling; if (!ok) { hurt(p, 8); } }
        return;
    }
    // --- held in the air by Eleven, then slammed ---
    if (p.stHold) {
        var by = holders.get(p);
        p.stHold--;
        if (p.stHold > 20 && pixelTicks % 2 === 0) { move(p, 0, -1); }
        if (by && !by.del && pixelTicks % 2 === 0) { beam("psychic", { x: by.x, y: by.y - 1 }, p, 3); }
        if (!by || by.del || p.stHold <= 0) { delete p.stHold; p.stSlam = true; }
        return;
    }
    if (p.stSlam) {
        for (var k = 0; k < 3; k++) {
            if (!move(p, 0, 1)) { delete p.stSlam; wave("psychic", p.x, p.y, 4); hurt(p, 22); return; }
        }
        return;
    }
    // --- Vecna's curse ---
    if (p.stCurse) { curseTick(p); return; }

    if (!d.fly && fall(p)) { return; }
    if (p.stStun > pixelTicks) { return; }

    // --- pick a target ---
    var t = minds.get(p);
    if (!t || t.del || !enemies(d.side, side(t)) || (pixelTicks + p.x) % 12 === 0) {
        t = nearest(p, battle ? 200 : d.sight || 30, foeOf(p));
        minds.set(p, t);
    }
    var gap = t ? dist(p, t) : 999;

    // --- move ---
    if (chance(d.speed || 0.35)) {
        var dir = t ? Math.sign(t.x - p.x) : 0;
        var scared = d.side === "good" && !d.brave && p.stHp < p.stMax * 0.3;
        if (t && scared && gap < 14) { walk(p, -dir || 1); }
        else if (t && d.fly) { move(p, dir, 0); move(p, 0, Math.sign(t.y - (d.hover || 0) - p.y)); if (chance(0.3)) { move(p, rnd(-1, 1), rnd(-1, 1)); } }
        else if (t && d.keep) {
            var keep = d.keep + p.stSpot;
            if (gap < keep * 0.5) { walk(p, -dir || 1); }
            else if (gap > keep || !sees(p, t)) { walk(p, dir); }
        }
        else if (t) { if (Math.abs(t.x - p.x) > 1 || gap > 2.5) { walk(p, dir); } }
        else if (d.goal && d.goal(p)) { /* walking somewhere special */ }
        else if (d.fly) { move(p, rnd(-1, 1), rnd(-1, 1)); }
        else {
            var pal = d.side === "good" && pixelTicks % 3 === 0 ? nearest(p, 60, friendOf(p)) : null;
            if (pal && dist(p, pal) < 3) { walk(p, Math.sign(p.x - pal.x) || pick([-1, 1])); }
            else if (pal && dist(p, pal) > 12) { walk(p, Math.sign(pal.x - p.x)); }
            else if (chance(0.25)) { walk(p, pick([-1, 1])); }
        }
    }

    // --- fight ---
    if (t && d.melee && gap <= 2.9 && ready(p, "melee", (d.meleeTime || 14) * 1.7)) {
        hurt(t, d.melee, null, p);
                if (d.onHit && !t.del) { d.onHit(p, t); }
    }
    if (d.act && !p.del && DEFS[p.element] === d) { d.act(p, t && !t.del ? t : null, gap); }
}

function addChar(name, d) {
    DEFS[name] = d;
    if (d.head) {
        elements[name + "_head"] = {
            name: (d.name || name) + " head", color: d.head, behavior: STILL, category: CAT, state: "solid", density: 1100,
            hidden: true, excludeRandom: true, movable: true, stOwner: name,
            tick: function (p) {
                var b = at(p.x, p.y + 1);
                if (b && b.element === name) { p.stLost = 0; return; }
                p.stLost = (p.stLost || 0) + 1;
                if (p.stLost > 4) { deletePixel(p.x, p.y); }
            }
        };
    }
    elements[name] = {
        name: d.name || name, color: d.color, behavior: STILL, category: CAT, state: "solid", density: 1100,
        movable: true, excludeRandom: true, desc: d.desc + " (" + d.hp + " HP)", tick: charTick
    };
}

// ============================================================
// HEROES
// ============================================================
addChar("eleven", {
    side: "good", hp: 150, brave: true, keep: 13, speed: 0.35,
    head: ["#6b4a35","#5e402d"], color: ["#e59bb0","#d98aa2"],
    desc: "Lifts monsters and slams them down, duels Vecna mind to mind, blasts everything when swarmed, and seals gates",
    goal: function (p) { // no enemies around: go find a gate
        var g = roster().gates.filter(function (g) { return !g.del; }).sort(function (a, b) { return dist(p, a) - dist(p, b); })[0];
        if (!g) { return false; }
        if (dist(p, g) > 12) { walk(p, Math.sign(g.x - p.x)); }
        return true;
    },
    act: function (p, t, gap) {
        // Seal the closest gate, even mid-fight
        var gates = roster().gates;
        for (var i = 0; i < gates.length; i++) {
            if (!gates[i].del && dist(p, gates[i]) < 16) {
                gates[i].stHp = (gates[i].stHp === undefined ? 150 : gates[i].stHp) - 1;
                if (pixelTicks % 3 === 0) { beam("psychic", { x: p.x, y: p.y - 1 }, gates[i]); }
                break;
            }
        }
        if (!t) { if (pixelTicks % 40 === 0) { heal(p, 2); } return; }
        var close = within(p, 14, foeOf(p));
        if ((close.length >= 4 || p.stHp < p.stMax * 0.35) && close.length && ready(p, "scream", 420)) {
            wave("psychic", p.x, p.y, 16, 1.5);
            close.forEach(function (q) { hurt(q, 30, null, p); if (!q.del) { fling(q, q.x - p.x, -1, 9); } });
            return;
        }
        if (t.element === "vecna" && gap < 26) { // mind vs mind
            if (ready(p, "clash", 200)) { p.stClash = 40; }
            if (p.stClash > 0) {
                p.stClash--;
                var a = { x: p.x, y: p.y - 1 }, b = { x: t.x, y: t.y - 1 }, m = 0.5 + Math.sin(pixelTicks * 0.2) * 0.2;
                var mid = { x: a.x + (b.x - a.x) * m, y: Math.max(4, a.y + (b.y - a.y) * m - 12) }; // beams meet above the crowd
                beam("psychic", a, mid, 3); beam("red", b, mid, 3);
                for (var c = 0; c < 4; c++) { glow("hit", mid.x + rnd(-1, 1), mid.y + rnd(-1, 1), 3, true); }
                if (p.stClash % 8 === 0) { hurt(t, 7, null, p); hurt(p, 3); }
                if (p.stClash === 0) { wave("psychic", mid.x, mid.y, 10, 1.5); }
                return;
            }
        }
        if (gap < 24 && ready(p, "power", 60)) {
            if (DEFS[t.element].boss) { beam("psychic", { x: p.x, y: p.y - 1 }, t); hurt(t, 14, null, p); }
            else if (chance(0.65)) { t.stHold = 34; delete t.stFling; holders.set(t, p); } // lift and slam
            else { beam("psychic", { x: p.x, y: p.y - 1 }, t); hurt(t, 12, null, p); if (!t.del) { fling(t, t.x - p.x, -1, 9); } }
        }
    }
});
addChar("mike", {
    side: "good", hp: 65, melee: 7, speed: 0.35,
    head: ["#5a4a48","#504240"], color: ["#3f5f8a","#38557c"],
    desc: "The party leader. Rallies nearby friends so they hit 40% harder",
    act: function (p, t) {
        if (t && ready(p, "rally", 160)) {
            wave("heal", p.x, p.y, 5);
            within(p, 14, friendOf(p)).concat([p]).forEach(function (q) { q.stBuff = pixelTicks + 120; heal(q, 5); });
        }
    }
});
addChar("dustin", {
    side: "good", hp: 65, melee: 6, speed: 0.33,
    head: ["#c23b3b","#3b62c2"], color: ["#5f8f57","#527e4b"],
    desc: "Tames demodogs. One of them could be the next Dart",
    act: function (p, t, gap) {
        if (t && t.element === "demodog" && gap < 7 && ready(p, "tame", 260)) {
            burst("heal", t.x, t.y, 2, 6);
            become(t, "dart");
        }
    }
});
addChar("lucas", {
    side: "good", hp: 70, melee: 7, keep: 12, speed: 0.38,
    head: ["#6a4632","#5e3e2c"], color: ["#8a7a3c","#c9a53c"],
    desc: "Deadly accurate with the wrist rocket",
    act: function (p, t, gap) { if (t && gap < 24 && sees(p, t) && ready(p, "shot", 18)) { shoot(p, t, "rock", 0.08); } }
});
addChar("will", {
    side: "good", hp: 60, melee: 5, keep: 10, speed: 0.33,
    head: ["#5b3d26","#4f3420"], color: ["#b5894a","#a87d42"],
    desc: "Feels the hive mind. Scrambles it to freeze every nearby monster",
    act: function (p, t) {
        if (t && side(t) === "evil" && ready(p, "sense", 200)) {
            wave("shadow", p.x, p.y, 12);
            within(p, 15, function (q) { return side(q) === "evil"; }).forEach(function (q) { stun(q, DEFS[q.element].boss ? 15 : 50); });
        }
    }
});
addChar("max", {
    side: "good", hp: 70, melee: 9, speed: 0.75, music: true,
    head: ["#c2542b","#b34a24"], color: ["#3f9aa8","#d9c24a"],
    desc: "Fast on her skateboard. Her walkman blocks Vecna's curse for everyone close by"
});
addChar("steve", {
    side: "good", hp: 110, melee: 17, meleeTime: 16, speed: 0.42, brave: true,
    head: ["#4a3020","#573a27"], color: ["#4a7ae0","#426cd0"],
    desc: "Nail bat. Hits like a truck and knocks monsters back",
    onHit: function (p, t) {
        if (!chance(0.35)) { return; }
        wave("hit", p.x, p.y, 3); // full spin: hits everyone around him
        within(p, 4, foeOf(p)).forEach(function (q) { hurt(q, 8, null, p); if (!q.del) { fling(q, q.x - p.x, 0, 4); } });
    }
});
addChar("robin", {
    side: "good", hp: 65, melee: 5, keep: 13, speed: 0.36,
    head: ["#b08a55","#a37e4b"], color: ["#7a2f3a","#6b2832"],
    desc: "Throws molotovs. Monsters hate fire",
    act: function (p, t, gap) { if (t && gap > 5 && gap < 22 && sees(p, t) && ready(p, "fire", 75)) { shoot(p, t, "molotov"); } }
});
addChar("nancy", {
    side: "good", hp: 65, melee: 6, keep: 18, speed: 0.36, sight: 38,
    head: ["#6b4630","#5e3d29"], color: ["#c9b7a0","#8a6f8f"],
    desc: "Best shot in Hawkins. Long range rifle",
    act: function (p, t, gap) { if (t && gap < 36 && sees(p, t) && ready(p, "gun", 22)) { shoot(p, t, "bullet", 0.03); } }
});
addChar("jonathan", {
    side: "good", hp: 70, melee: 9, speed: 0.36,
    head: ["#6a5030","#5c4529"], color: ["#8a8a9a","#7a7a8a"],
    desc: "His camera flash blinds everything in front of him",
    act: function (p, t, gap) {
        if (t && gap < 9 && ready(p, "flash", 120)) {
            burst("hit", p.x + Math.sign(t.x - p.x) * 4, p.y - 1, 3, 14);
            within(p, 10, foeOf(p)).forEach(function (q) { stun(q, 35); });
        }
    }
});
addChar("hopper", {
    side: "good", hp: 140, melee: 14, keep: 7, speed: 0.33, brave: true,
    head: ["#7a5a3a","#6b4e32"], color: ["#8a7350","#7a6544"],
    desc: "The chief. Flamethrower up close, shotgun at range",
    act: function (p, t, gap) {
        if (!t || !sees(p, t)) { return; }
        if (gap < 11) { if (ready(p, "flame", 5)) { shoot(p, t, "flame", 0.5); } }
        else if (gap < 24 && ready(p, "gun", 45)) { for (var i = 0; i < 4; i++) { shoot(p, t, "pellet", 0.35); } }
    }
});
addChar("joyce", {
    side: "good", hp: 70, melee: 11, speed: 0.34, brave: true,
    head: ["#4a2f20","#3f281b"], color: ["#6f7f4a","#62703f"],
    desc: "Swings an axe and hangs lights that warn and power up her friends",
    act: function (p) {
        if (ready(p, "lights", 240)) {
            var x = p.x + rnd(-6, 6), y = p.y - rnd(5, 7), near = 0;
            for (var i = -4; i <= 4; i++) { var q = at(x + i, y); if (q && q.element === "christmas_lights") { near++; } }
            if (!near) { for (var j = -2; j <= 2; j++) { var l = make("christmas_lights", x + j, y); if (l) { l.stTemp = 900; } } }
        }
    }
});
addChar("eddie", {
    side: "good", hp: 75, keep: 12, melee: 6, speed: 0.34, music: true, brave: true,
    head: ["#6a4a38","#5e4030"], color: ["#d03050","#c02848"],
    desc: "Shreds a guitar solo that stuns monsters and blocks Vecna's curse",
    act: function (p, t, gap) {
        if (!t) { return; }
        if (gap < 22 && ready(p, "note", 24)) { shoot(p, t, "note", 0.2); }
        if (ready(p, "solo", 320)) {
            wave("music", p.x, p.y - 1, 6); wave("music", p.x, p.y - 1, 14, 1.4);
            within(p, 14, foeOf(p)).forEach(function (q) { hurt(q, q.element === "demobat" ? 20 : 8, null, p); if (!q.del) { stun(q, 45); } });
        }
    }
});
addChar("dart", {
    side: "good", hp: 40, melee: 11, meleeTime: 10, speed: 0.7, brave: true,
    color: ["#7a8a5a","#c9b84a"],
    desc: "A tamed demodog. Fights for the party, loves nougat"
});

// ============================================================
// MONSTERS & VILLAINS
// ============================================================
function evilCount() { return roster().evil; }
function eat(p, t) { if (side(t) === "civ" || !t.stHp) { return; } heal(p, 3); }

addChar("demogorgon", {
    side: "evil", hp: 110, melee: 18, meleeTime: 20, speed: 0.45, sight: 40, fireWeak: 3,
    head: ["#ff5a78","#f04a68"], color: ["#b09a86","#a08a76"],
    desc: "Leaps at its prey and heals by feeding. Very weak to fire",
    onHit: eat,
    act: function (p, t, gap) {
        if (t && gap > 5 && gap < 15 && ready(p, "leap", 90)) { p.stFling = [Math.sign(t.x - p.x) || 1, -1, 3]; }
        if (pixelTicks % 30 === 0) { heal(p, 1); }
    }
});
addChar("demodog", {
    side: "evil", hp: 28, melee: 8, meleeTime: 12, speed: 0.7, fireWeak: 3,
    color: ["#9a7f68","#a88c74"],
    desc: "Fast pack hunter. Dustin can tame it"
});
addChar("demobat", {
    side: "evil", hp: 10, melee: 4, meleeTime: 12, speed: 0.8, fly: true, fireWeak: 3,
    color: ["#8a5f86","#9a6c94"],
    desc: "Flies in swarms and drains health",
    onHit: eat
});
addChar("vecna", {
    side: "evil", hp: 380, boss: true, melee: 16, keep: 14, speed: 0.22, sight: 50, fireWeak: 2,
    head: ["#e08a80","#d07a72"], color: ["#a02838","#b03242"],
    desc: "Calls red lightning and curses heroes one by one. Each curse that finishes opens a new gate. Music breaks it",
    act: function (p, t, gap) {
        if (t && gap < 26 && ready(p, "vine", 40)) { shoot(p, t, "vine", 0.1); }
        if (t && gap < 9 && ready(p, "push", 130)) {
            wave("red", p.x, p.y, 9, 1.5);
            within(p, 10, foeOf(p)).forEach(function (q) { hurt(q, 8, null, p); if (!q.del) { fling(q, q.x - p.x, -1, 6); } });
        }
        if (t && ready(p, "storm", 170)) { // red lightning
            var z = pick(within(p, 60, foeOf(p)).concat([t]));
            bolt("red", z.x, z.y); wave("red", z.x, z.y, 5);
            blast(z.x, z.y, 4, 14, null, p, "evil");
        }
        if (ready(p, "curse", 420)) {
            var v = within(p, 60, function (q) {
                var d = DEFS[q.element];
                return d && d.side === "good" && d.head && !d.music && q.element !== "eleven" && !q.stCurse && !musicNear(q);
            }).sort(function (a, b) { return (a.stHp || 0) - (b.stHp || 0); })[0]; // goes for the weakest
            if (v) { v.stCurse = S.curseTime; }
        }
    },
    onDeath: function (p) { wave("red", p.x, p.y, 24, 1.5); wave("red", p.x, p.y, 14);
        roster().gates.forEach(function (g) { g.stHp = 0; }); // his gates die with him
        }
});
function musicNear(p) {
    if (nearest(p, 9, function (q) { return DEFS[q.element] && DEFS[q.element].music; })) { return true; }
    for (var x = p.x - 6; x <= p.x + 6; x++) {
        for (var y = p.y - 6; y <= p.y + 6; y++) { var q = at(x, y); if (q && q.element === "walkman") { return true; } }
    }
    return false;
}
function curseTick(p) {
    p.stCurse--;
    if (p.stCurse > S.curseTime - 6) { move(p, 0, -1); } // lifted off the ground
    if (p.stCurse % 25 === 0) { wave("red", p.x, p.y, 4, 0.7); } // the clock is ticking
    if (pixelTicks % 5 === 0) {
        var saved = musicNear(p);
        var vecna = roster().list.some(function (q) { return !q.del && q.element === "vecna"; });
        if (saved || !vecna) {
            delete p.stCurse;
            burst("music", p.x, p.y, 3, 10);
            return;
        }
    }
    if (p.stCurse <= 0) {
        var x = p.x, y = p.y;
        kill(p);
        wave("red", x, y, 12, 1.2);
        if (roster().gates.length < S.maxGates) { make("st_gate", x, y - 1); }
    }
}
addChar("mind_flayer", {
    side: "evil", hp: 240, boss: true, melee: 14, fly: true, hover: 9, speed: 0.2, sight: 70, fireWeak: 2,
    head: ["#9a70e8","#8a60d8"], color: ["#6a48b0","#5a3c98"],
    desc: "A living storm. Sends out shadow that takes over people",
    act: function (p, t, gap) {
        var a = pixelTicks * 0.35; // swirling storm cloud
        for (var i = 0; i < 3; i++) { glow("shadow", p.x + Math.cos(a + i*2.1)*4, p.y + Math.sin(a + i*2.1)*2.5, 6, true); }
        if (ready(p, "shadow", 80)) { for (var j = 0; j < 2; j++) { make("shadow_particle", p.x + rnd(-3, 3), p.y + rnd(1, 3)); } }
        if (t && gap < 16 && ready(p, "strike", 60)) { beam("shadow", p, t); hurt(t, 10, null, p); }
    },
    onDeath: function (p) { wave("shadow", p.x, p.y, 26, 1.5); burst("shadow", p.x, p.y, 7, 30); }
});
addChar("flayed", {
    side: "evil", hp: 32, melee: 7, speed: 0.35, fireWeak: 2,
    head: ["#8a7f86","#7a7078"], color: ["#6a6090","#7a70a0"],
    desc: "A person controlled by the Mind Flayer"
});
addChar("billy", {
    side: "evil", hp: 130, melee: 15, meleeTime: 15, speed: 0.45, fireWeak: 2,
    head: ["#b8924a","#a8843f"], color: ["#8a2f2f","#7a2828"],
    desc: "Flayed and furious. Throws people across the room",
    onHit: function (p, t) { fling(t, t.x - p.x, -1, 5); }
});
addChar("soviet_soldier", {
    side: "soviet", hp: 40, melee: 7, keep: 15, speed: 0.3,
    head: ["#5a5f3f","#4e5336"], color: ["#6a6f4a","#5d6240"],
    desc: "Shoots at heroes and monsters alike",
    act: function (p, t, gap) { if (t && gap < 26 && sees(p, t) && ready(p, "gun", 26)) { shoot(p, t, "bullet", 0.2); } }
});

// ============================================================
// THE UPSIDE DOWN
// ============================================================
elements.shadow_particle = {
    name: "shadow particle", color: ["#8a5fd0","#6a48b0"], behavior: STILL, category: CAT, state: "gas", density: 1,
    movable: true, hidden: true, excludeRandom: true,
    desc: "Possesses ordinary people and badly wounded heroes. Burns away in fire",
    tick: function (p) {
        p.stLife = (p.stLife === undefined ? 320 : p.stLife) - 1;
        if (p.stLife <= 0) { deletePixel(p.x, p.y); return; }
        var t = nearest(p, 25, function (q) {
            if (q.element === "body") { return true; }
            var d = DEFS[q.element];
            return d && d.head && (d.side === "good" || d.side === "soviet") && q.element !== "eleven" && q.stHp < q.stMax * 0.4;
        });
        var dx = t && chance(0.6) ? Math.sign(t.x - p.x) : rnd(-1, 1);
        var dy = t && chance(0.6) ? Math.sign(t.y - p.y) : rnd(-1, 1);
        if (free(p.x + dx, p.y + dy)) { movePixel(p, p.x + dx, p.y + dy); }
        for (var i = 0; i < 8; i++) {
            var n = at(p.x + AROUND[i][0], p.y + AROUND[i][1]);
            if (n && HOT[n.element]) { deletePixel(p.x, p.y); return; }
        }
        if (t && dist(p, t) < 2.3 && chance(0.25)) {
            burst("shadow", t.x, t.y, 2, 8);
            become(t, "flayed");
            deletePixel(p.x, p.y);
        }
    }
};

var KEEP = { wall:1, st_gate:1, st_gate_edge:1, hive_vine:1, upside_down:1, christmas_lights:1, walkman:1, ash:1, demodog_egg:1, eggo:1, hawkins_battle:1 };
function creep(p) { // grow one vine along a surface or into terrain
    var g = pick(AROUND), x = p.x + g[0], y = p.y + g[1];
    if (outOfBounds(x, y)) { return; }
    var q = pixelMap[x][y], v = null;
    if (q) {
        if (KEEP[q.element] || soft(q) || bodyOf(q) || elements[q.element].stOwner || q.element === "head" || elements[q.element].hardness === 1 || !chance(0.3)) { return; }
        changePixel(q, "hive_vine"); v = q;
    } else {
        for (var i = 0; i < 8 && !v; i++) { // only cling next to something solid
            var n = at(x + AROUND[i][0], y + AROUND[i][1]);
            if (n && n !== p && !soft(n) && !bodyOf(n) && n.element !== "hive_vine" && !elements[n.element].stOwner) { v = make("hive_vine", x, y); }
        }
    }
    if (v) { v.stGen = (p.stGen || 0) + 1; }
}
elements.hive_vine = {
    name: "hive vine", color: ["#3a2228","#4a2a30","#2c1a20"], behavior: STILL, category: CAT, state: "solid", density: 1200,
    burn: 60, burnTime: 80, burnInto: "ash", tempHigh: 300, stateHigh: "fire", excludeRandom: true,
    desc: "Creeps over everything and stings people. Burn it! Withers when every gate, boss and upside down block is gone",
    tick: function (p) {
        var gen = p.stGen || 0;
        if (gen < S.vineReach && chance(0.006)) { creep(p); }
        if (chance(0.0002)) { make("upside_down_spore", p.x, p.y - 1); }
        if (gen > 0 && chance(0.01) && !roster().hive) { changePixel(p, "ash"); return; }
        if (chance(0.03)) {
            var b = bodyOf(at(p.x + rnd(-1, 1), p.y - 1));
            if (b && side(b) !== "evil") { hurt(b, 2); }
        }
    }
};
elements.upside_down = {
    name: "upside down", color: ["#1f2a3a","#2a3547","#4a2a35"], behavior: STILL, category: CAT, state: "solid", density: 2000,
    hardness: 0.7, excludeRandom: true,
    desc: "The other side leaking in. Endlessly grows vines and spores",
    tick: function (p) {
        if (chance(0.02)) { creep(p); }
        if (chance(0.001)) { make("upside_down_spore", p.x + rnd(-1, 1), p.y - 1); }
    }
};
elements.upside_down_spore = {
    name: "upside down spore", color: ["#aab4c4","#c4ccd8","#8a94a6"], behavior: STILL, category: CAT, state: "gas", density: 0.5,
    movable: true, hidden: true, excludeRandom: true, desc: "Floating ash from the other side. Harmless, very creepy",
    tick: function (p) {
        p.stLife = (p.stLife === undefined ? rnd(150, 350) : p.stLife) - 1;
        if (p.stLife <= 0) { deletePixel(p.x, p.y); return; }
        if (chance(0.25)) { var x = p.x + rnd(-1, 1), y = p.y + rnd(-1, 1); if (free(x, y)) { movePixel(p, x, y); } }
    }
};

elements.st_gate = {
    name: "gate", color: ["#ff3b2a","#ff6a3a"], behavior: STILL, category: CAT, state: "solid", density: 9000, hardness: 1,
    excludeRandom: true, desc: "A rip into the Upside Down. Monsters keep coming until Eleven seals it",
    onPlace: function (p) {
        p.stHp = 150;
        for (var y = -3; y <= 3; y++) {
            for (var x = -1; x <= 1; x++) {
                if ((x || y) && Math.abs(x) * 3 + Math.abs(y) <= 4) {
                    var e = make("st_gate_edge", p.x + x, p.y + y);
                    if (e) { e.stCore = [p.x, p.y]; }
                }
            }
        }
    },
    tick: function (p) {
        if (p.stHp === undefined) { p.stHp = 150; }
        if (p.stHp <= 0) {
            wave("psychic", p.x, p.y, 14, 1.3);
            deletePixel(p.x, p.y);
            return;
        }
        if (pixelTicks % 45 === 0) { wave("red", p.x, p.y, 5, 0.6); } // slow heartbeat
        if (chance(0.008)) { make("upside_down_spore", p.x + rnd(-4, 4), p.y + rnd(-4, 4)); }
        p.stTimer = (p.stTimer || 0) + 1;
        if (p.stTimer >= S.gateSpawnTime) {
            p.stTimer = 0;
            if (evilCount() < S.maxMonsters) {
                var roll = Math.random();
                var el = roll < 0.12 ? "demogorgon" : roll < 0.55 ? "demodog" : "demobat";
                for (var i = 0; i < (el === "demobat" ? 3 : 1); i++) { make(el, p.x + pick([-3, 3]) + rnd(-1, 1), p.y + rnd(-1, 2)); }
            }
        }
        // Root vines into the nearest ground
        if (chance(0.004)) {
            for (var d = 1; d < 14; d++) {
                var x = p.x + rnd(-1, 1), q = at(x, p.y + d);
                if (q && !soft(q) && !bodyOf(q) && !KEEP[q.element] && !elements[q.element].stOwner) { var v = make("hive_vine", x, p.y + d - 1); if (v) { v.stGen = 1; } break; }
            }
        }
    }
};
elements.st_gate_edge = {
    name: "gate edge", color: ["#8a1420","#b01c24","#5a0c18"], behavior: STILL, category: CAT, state: "solid", density: 9000, hardness: 1,
    hidden: true, excludeRandom: true,
    tick: function (p) {
        var c = p.stCore && at(p.stCore[0], p.stCore[1]);
        if (!c || c.element !== "st_gate") { deletePixel(p.x, p.y); }
        else if (chance(0.05)) { p.color = pick(GLOW.red); }
    }
};
elements.demodog_egg = {
    name: "demodog egg", color: ["#8a9a5a","#7a8a4c"], behavior: behaviors.POWDER, category: CAT, state: "solid", density: 1100,
    burn: 50, burnTime: 60, burnInto: "ash", excludeRandom: true, desc: "Gives it a little while... then it hatches",
    tick: function (p) {
        p.stAge = (p.stAge || 0) + 1;
        if (p.stAge > 200 && chance(0.02)) { burst("heal", p.x, p.y, 2, 5); changePixel(p, "demodog"); }
    }
};

// ============================================================
// ITEMS
// ============================================================
elements.christmas_lights = {
    name: "christmas lights", color: ["#5a2020","#205a2a","#20305a","#5a5020"], behavior: STILL, category: CAT, state: "solid", density: 1500,
    excludeRandom: true, desc: "Light up when monsters are close, and power up nearby heroes",
    tick: function (p) {
        if (p.stTemp !== undefined && --p.stTemp <= 0) { deletePixel(p.x, p.y); return; }
        if ((pixelTicks + p.x) % 8 !== 0) { return; }
        var danger = nearest(p, 18, function (q) { return side(q) === "evil"; });
        if (danger) {
            p.stLit = true;
            p.color = pick(["rgb(255,60,60)","rgb(70,255,90)","rgb(80,140,255)","rgb(255,230,70)"]);
            within(p, 14, function (q) { return side(q) === "good"; }).forEach(function (q) { q.stBuff = Math.max(q.stBuff || 0, pixelTicks + 20); });
        }
        else if (p.stLit) { p.stLit = false; p.color = pixelColorPick(p); }
    }
};
elements.walkman = {
    color: ["#3a6aa8","#d9d9d9","#e08a2a"], behavior: behaviors.POWDER, category: CAT, state: "solid", density: 1500,
    excludeRandom: true, desc: "Plays your favorite song. Protects anyone close from Vecna's curse",
    tick: function (p) { if (chance(0.06)) { glow("music", p.x + rnd(-2, 2), p.y - rnd(1, 3), 8); } }
};
elements.eggo = {
    color: ["#d9a441","#c98f30","#e8b95a"], behavior: behaviors.POWDER, category: CAT, state: "solid", density: 700,
    isFood: true, excludeRandom: true, desc: "Heals any hero who eats it. Eleven gets double",
    tick: function (p) {
        if (!chance(0.2)) { return; }
        var t = nearest(p, 2.5, function (q) { return side(q) === "good" && q.stHp < q.stMax; });
        if (t) { heal(t, t.element === "eleven" ? 50 : 25); burst("heal", t.x, t.y - 1, 2, 5); deletePixel(p.x, p.y); }
    }
};

// ============================================================
// HAWKINS BATTLE - place one pixel, survive 5 waves
// ============================================================
var battle = null;
var TEAM = ["eleven","steve","hopper","nancy","dustin","lucas","max","eddie"];
var WAVES = [
    ["The demodogs are coming", ["demodog","demodog","demodog","demodog"]],
    ["Demogorgon!", ["demogorgon","demogorgon","demobat","demobat","demobat"]],
    ["The flayed", ["billy","flayed","flayed","flayed","demogorgon"]],
    ["The Mind Flayer", ["mind_flayer","demodog","demodog","demodog"]],
    ["VECNA", ["vecna","st_gate","demogorgon","demogorgon"]]
];
function drop(el, x, y) { // find open space near x, y
    x = Math.max(3, Math.min(width - 3, Math.round(x)));
    for (var i = 0; i < 40; i++) {
        var nx = x + (i % 2 ? -1 : 1) * (i >> 2), ny = y - (i % 4);
        if (free(nx, ny) && free(nx, ny - 1)) { return make(el, nx, ny); }
    }
}
function director() {
    if (!battle) { return; }
    var b = battle;
    if (pixelTicks < b.last) { battle = null; return; } // the screen was reset
    b.last = pixelTicks;
    if (pixelTicks % 10 !== 0) { return; }
    var heroes = 0, foes = 0;
    currentPixels.forEach(function (p) {
        if (p.del) { return; }
        if (side(p) === "good") { heroes++; } else if (side(p) === "evil" || p.element === "st_gate") { foes++; }
    });
    if (!heroes) { logMessage("Hawkins has fallen"); wave("red", b.x, b.y, 45, 1.5); battle = null; return; }
    if (foes) { b.rest = pixelTicks + 70; return; } // short breather after each wave
    if (pixelTicks < b.rest) { return; }
    if (b.n > 0) {
        roster().list.forEach(function (p) { if (!p.del && side(p) === "good" && p.stMax) { heal(p, p.stMax * S.heroHeal); } });
    }
    if (b.n >= WAVES.length) {
        logMessage("Hawkins is safe!");
        ["psychic","music","heal"].forEach(function (k, i) { wave(k, b.x + (i - 1) * 24, Math.max(12, b.y - 22), 14 + i * 3); });
        battle = null;
        return;
    }
    var w = WAVES[b.n++], x = b.x + 24, gap = Math.max(3, Math.min(8, (width - x - 6) / w[1].length));
    logMessage("Wave " + b.n + ": " + w[0]);
    w[1].forEach(function (el, i) {
        var high = el === "demobat" ? 14 : el === "mind_flayer" ? 20 : el === "st_gate" ? 8 : 0;
        var p = drop(el, el === "st_gate" ? width - 8 : x + i * gap, Math.max(5, b.y - high));
        if (p) { wave(el === "vecna" ? "red" : "shadow", p.x, p.y, 5); }
    });
    if (b.n === WAVES.length) { bolt("red", x, b.y); }
}
elements.hawkins_battle = {
    name: "hawkins battle", color: ["#ff2a2a","#d01a2a"], behavior: STILL, category: CAT, state: "solid", density: 1000,
    excludeRandom: true, desc: "Eight heroes against five waves of monsters. Place it above a floor, near the middle",
    tick: function (p) {
        var x = p.x, y = p.y;
        deletePixel(x, y);
        if (battle && pixelTicks >= battle.last) { return; } // one battle at a time
        var gap = Math.max(2, Math.min(5, (x - 4) / TEAM.length));
        TEAM.forEach(function (n, i) { drop(n, x - i * gap, y); });
        battle = { x: x, y: y, n: 0, rest: pixelTicks + 50, last: pixelTicks };
        wave("psychic", x, y, 8);
    }
};

console.log("Stranger Things mod loaded. Friends don't lie.");
})();

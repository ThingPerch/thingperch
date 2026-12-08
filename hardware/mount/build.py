#!/usr/bin/env python3
"""Folding arm that holds the device beside the laptop screen, using its official magnetic disc. All sizes in mm.
Writes SolidCraft command scripts: piastra (glued behind the lid), braccio (hinged), testa (disc seat), provino-sede, and two assembly views.

Axes: x to the right (0 = right edge of the lid), y towards the back of the lid (0 = screen face), z up (0 = centre of the arm).
Seat dimensions measured on Desk_Thing.stl by Bigbossdanny, https://www.thingiverse.com/thing:5517242 (CC BY); redrawn here, not copied."""
import json, math, pathlib, sys

LID_T = 8.0                      # ESTIMATE: lid thickness where the plate sits. Measure and change.
DEV_W, DEV_H, DEV_T = 64.0, 124.0, 20.0   # estimates, only used to check clearances
PLATE_T, PLATE_L, PLATE_H = 3.5, 68.0, 30.0
SET_BACK = 0.0                   # where the device screen sits when open: 0 = flush with the laptop screen, positive = further back
FACE_GAP = 2.0                   # ESTIMATE: how far the magnetic disc keeps the device off the head
ARM_T, ARM_H, ARM_L = 6.0, 18.0, 36.0     # ARM_L: hinge axis to disc centre
EAR_T, PLAY = 5.0, 0.2
EAR_X0, EAR_BACK = -11.0, 3.0    # ear root, and how far it reaches behind the hinge axis (the closed device passes just behind)
M3, PILOT = 3.4, 2.6                      # clearance and self-tapping holes
HX = 4.0                                  # hinge axis, just past the lid edge
SEAT_D, SEAT_DEPTH, POCKET_D, POCKET_DEPTH, PIN, PIN_AT, SCREW_D = 33.02, 3.81, 10.03, 2.79, 5.97, 9.05, 3.56
HEAD_D, HEAD_T, HEAD_SCREW_Z = 38.0, 8.0, 11.0
# The arm is a step: its end sits behind the device so that the screen is flush when open. Closing mirrors everything about the hinge axis,
# so the axis is placed half way between the back of the arm end and the plate.
END_Y = SET_BACK + DEV_T + FACE_GAP + HEAD_T          # front face of the arm end, where the head is screwed
HY = (END_Y + ARM_T + LID_T + PLATE_T + 0.5) / 2      # hinge axis
STEP_X0, STEP_X1 = 11.0, 19.0                         # the step is between the hinge and the head
HERE = pathlib.Path(__file__).parent
r = lambda v: [round(x, 3) for x in v]

def box(x0, y0, z0, x1, y1, z1, op='join'):
    return {'command': 'solid.box', 'params': {'length': round(x1 - x0, 3), 'width': round(y1 - y0, 3), 'height': round(z1 - z0, 3), 'corner': r((x0, y0, z0)), 'operation': op}}
def cyl(d, base, h, axis='Z', op='join'):
    return {'command': 'solid.cylinder', 'params': {'diameter': d, 'height': round(h, 3), 'base': r(base), 'axis': axis, 'operation': op}}

def plate():
    half = ARM_H / 2 + PLAY
    c = [box(-PLATE_L - 2, LID_T, -PLATE_H / 2, -2, LID_T + PLATE_T, PLATE_H / 2, 'new')]
    for z0 in (half, -half - EAR_T):      # two ears reaching out to the hinge axis
        c += [box(EAR_X0, LID_T, z0, HX, HY + EAR_BACK, z0 + EAR_T), cyl(10, (HX, HY, z0), EAR_T)]
    c.append(cyl(M3, (HX, HY, -half - EAR_T - 1), 2 * (half + EAR_T) + 2, op='cut'))
    return c

def arm():
    cx, h = HX + ARM_L, ARM_H / 2
    c = [box(HX, HY - ARM_T / 2, -h, STEP_X1, HY + ARM_T / 2, h, 'new'), cyl(10, (HX, HY, -h), ARM_H),
         box(STEP_X0, HY - ARM_T / 2, -h, STEP_X1, END_Y + ARM_T, h), box(STEP_X0, END_Y, -h, cx, END_Y + ARM_T, h),
         cyl(HEAD_D, (cx, END_Y, 0), ARM_T, 'Y')]
    c.append(cyl(M3, (HX, HY, -ARM_H / 2 - 1), ARM_H + 2, op='cut'))
    for z in (-HEAD_SCREW_Z, HEAD_SCREW_Z):
        c.append(cyl(PILOT, (cx, END_Y - 1, z), ARM_T + 2, 'Y', 'cut'))
    c.append(cyl(SCREW_D, (cx, END_Y - 1, 0), ARM_T + 2, 'Y', 'cut'))
    return c

def seat(extra):   # lying flat, seat facing up: how it is printed
    floor = HEAD_T - SEAT_DEPTH
    c = [cyl(HEAD_D, (0, 0, 0), HEAD_T, op='new'), cyl(SEAT_D, (0, 0, floor), SEAT_DEPTH + 1, op='cut'),
         cyl(POCKET_D, (0, 0, floor - POCKET_DEPTH), POCKET_DEPTH + .01, op='cut'), cyl(SCREW_D, (0, 0, -1), HEAD_T + 2, op='cut')]
    for x in (-PIN_AT, PIN_AT):
        c.append(box(x - PIN / 2, -PIN / 2, floor - POCKET_DEPTH, x + PIN / 2, PIN / 2, floor + .01, 'cut'))
    if extra:      # the head: two M3 screws, heads sunk under the seat floor
        for y in (-HEAD_SCREW_Z, HEAD_SCREW_Z):
            c += [cyl(M3, (0, y, -1), HEAD_T + 2, op='cut'), cyl(6.2, (0, y, floor - 2.2), 2.21, op='cut')]
    return c

def turned(cmds, closed):   # 180 degrees about the hinge axis
    if not closed: return cmds
    out = []
    for c in cmds:
        p = dict(c['params'])
        if c['command'] == 'solid.box':
            x, y, z = p['corner']; p['corner'] = r((2 * HX - x - p['length'], 2 * HY - y - p['width'], z))
        else:
            x, y, z = p['base']; y2 = 2 * HY - y - (p['height'] if p.get('axis') == 'Y' else 0); p['base'] = r((2 * HX - x, y2, z))
        out.append({'command': c['command'], 'params': p})
    return out

def assembly(closed):   # for looking at only: lid, parts, and a block standing in for the device
    cx = HX + ARM_L
    head = [cyl(HEAD_D, (cx, END_Y - HEAD_T, 0), HEAD_T, 'Y', 'new')]
    device = [box(cx - DEV_W / 2, SET_BACK, -DEV_H / 2, cx + DEV_W / 2, SET_BACK + DEV_T, DEV_H / 2, 'new')]
    lid = [box(-130, 0, -110, 0, LID_T, 25, 'new')]
    return lid + plate() + turned(arm() + head + device, closed)

def collisions():
    """Swing the device and head from open (0) to closed (180) through the back and look for contact with lid, plate or ears."""
    cx = HX + ARM_L
    grid = lambda x0, x1, y0, y1: [(x0 + (x1 - x0) * i / 60, y0 + (y1 - y0) * j / 20) for i in range(61) for j in range(21)]
    # "tall" parts reach the height of the hinge ears (device, head, arm disc); the bar and the step pass between the ears
    tall = grid(cx - DEV_W / 2, cx + DEV_W / 2, SET_BACK, SET_BACK + DEV_T) + grid(cx - HEAD_D / 2, cx + HEAD_D / 2, END_Y - HEAD_T, END_Y + ARM_T)
    thin = grid(STEP_X0, STEP_X1, HY - ARM_T / 2, END_Y + ARM_T) + grid(STEP_X0, cx, END_Y, END_Y + ARM_T)
    lid = lambda X, Y: X < 0 and -0.5 < Y < LID_T + .3
    plate_back = lambda X, Y: -PLATE_L - 2 < X < -2 and LID_T <= Y < LID_T + PLATE_T + .3
    ears = lambda X, Y: (EAR_X0 < X < HX and LID_T <= Y < HY + EAR_BACK + .5) or math.hypot(X - HX, Y - HY) < 5.3
    bad = []
    for deg in range(0, 181):
        c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        turn = lambda x, y: (HX + (x - HX) * c - (y - HY) * s, HY + (x - HX) * s + (y - HY) * c)
        if any(lid(*q) or plate_back(*q) or ears(*q) for q in (turn(*p) for p in tall)) or any(lid(*q) or plate_back(*q) for q in (turn(*p) for p in thin)):
            bad.append(deg)
    return bad

def inward():
    """How many degrees past "open" the arm can turn towards the user before the device or the arm touches the lid's edge."""
    cx = HX + ARM_L
    grid = lambda x0, x1, y0, y1: [(x0 + (x1 - x0) * i / 80, y0 + (y1 - y0) * j / 28) for i in range(81) for j in range(29)]
    pts = (grid(cx - DEV_W / 2, cx + DEV_W / 2, SET_BACK, SET_BACK + DEV_T) + grid(cx - HEAD_D / 2, cx + HEAD_D / 2, END_Y - HEAD_T, END_Y + ARM_T)
           + grid(STEP_X0, STEP_X1, HY - ARM_T / 2, END_Y + ARM_T) + grid(STEP_X0, cx, END_Y, END_Y + ARM_T))
    for half in range(1, 181):
        c, s = math.cos(math.radians(-half / 2)), math.sin(math.radians(-half / 2))
        for x, y in pts:
            X, Y = HX + (x - HX) * c - (y - HY) * s, HY + (x - HX) * s + (y - HY) * c
            if X < .5 and -.5 < Y < LID_T + .5:
                return (half - 1) // 2
    return 90

parts = {'piastra': plate(), 'braccio': arm(), 'testa': seat(True), 'provino-sede': seat(False), 'assieme-aperto': assembly(False), 'assieme-chiuso': assembly(True)}
for name, cmds in parts.items():
    (HERE / (name + '.json')).write_text(json.dumps(cmds, indent=1))
bad = collisions()
print('urti durante la rotazione:', 'nessuno' if not bad else f'ad angoli {bad[0]}..{bad[-1]} gradi')
print('oltre la posizione aperta, verso chi guarda:', inward(), 'gradi')

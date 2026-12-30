"""Reconcile duplicate *views* of one native monitor before window selection.

A dedicated body-scope adapter and the general projection inventory can both
observe one immutable object. Keep the generic descriptor, including its
PROJECTION_ONLY limits. This stage never promotes any projection or replaces
the force, representation, geometric or residual guards in the reader.
"""
import math

_SIGNED = {'cl':2, 'cd':2, 'clp':1, 'cdp':1, 'clf':0, 'cdf':0}
_REQUIRED = {'monitor_id','report_id','report_name','report_type','representation_id',
             'system','raw_direction','axis','freestream_direction','force_option',
             'reference','iteration_first','iteration_last','total_samples','samples',
             'retained_tail','unit','acceptance','save_sha256'}
_GENERIC_DETAIL = {'coordinate_system_id','definition_records','usage','reason','component'}
_VIEW = {'monitor_name','basis','parts'}
def _identity(x):
    return type(x) is int and x>0

def _scope(p):
    rows=[]
    for b in p['parts']:
        if set(b)-{'name','native_name','boundary_id','region_id','fv_boundary_id','face_count'}:
            return None
        native=b.get('native_name') or b['name']
        values=tuple(b[k] for k in ('region_id','boundary_id','fv_boundary_id','face_count'))
        if not all(map(_identity,values)) or not native:return None
        rows.append(values+(native,))
    return sorted(rows) if rows and len({r[1] for r in rows})==len(rows) else None

def _equivalent(c,g,digest):
    a,b=c['projection'],g['projection']
    if not digest or a.get('save_sha256')!=digest or not a.get('basis'):return False
    if c['key'] not in _SIGNED or g['key']!='projection_'+str(a['monitor_id']):return False
    if not all(_identity(a[k]) for k in ('monitor_id','report_id','representation_id')):return False
    if b.get('usage')!='PROJECTION_ONLY' or not b.get('definition_records'):return False
    if a['report_type']!='ForceCoefficientReport' or a['force_option']!=_SIGNED[c['key']]:return False
    if a['system']!='LabCoordinateSystem' or not _identity(b['coordinate_system_id']):return False
    if set(a)-_VIEW!=_REQUIRED or set(b)-_VIEW-_GENERIC_DETAIL!=_REQUIRED:return False
    if any(type(a[k]) is not type(b[k]) or a[k]!=b[k] for k in _REQUIRED):return False
    if not _scope(a) or _scope(a)!=_scope(b):return False
    if set(c)!=set(g) or any(c[k]!=g[k] for k in c if k not in ('key','label','projection')):return False
    return (c['group']=='aero' and c['unit']=='' and c['source'] and a['unit']=='1' and
            len(c['points'])==a['samples']>0 and not a['retained_tail'] and
            all(len(t)==2 and all(type(x) in (int,float) and math.isfinite(x) for x in t)
                for t in c['points']))

def collapse(document,digest):
    curves=document.get('curves') or []
    packet=document.get('monitor_review') or {}
    if packet.get('state')=='paired' or document.get('kind')!='STAR-CCM+':return 0
    by_monitor={};by_report={}
    for c in curves:
        p=c.get('projection') or {}
        for index,key in ((by_monitor,'monitor_id'),(by_report,'report_id')):
            if _identity(p.get(key)):index.setdefault(p[key],[]).append(c)
    aliases=[];removed=set()
    for c in curves:
        if c.get('key') not in _SIGNED:continue
        try:
            a=c['projection'];pair=by_monitor[a['monitor_id']]
            if len(pair)!=2 or len(by_report[a['report_id']])!=2:continue
            g=pair[1] if pair[0] is c else pair[0]
            if not _equivalent(c,g,digest):continue
            aliases.append(dict(shared_with=c['key'],samples=len(c['points']),
                 descriptor={k:v for k,v in g.items() if k!='points'}))
            removed.add(id(g))
        except (KeyError,IndexError,ValueError,TypeError,OverflowError,AttributeError):
            continue
    if aliases:
        document['native_curve_aliases']=aliases
        document['curves']=[c for c in curves if id(c) not in removed]
    return len(aliases)

"""Generate dated, isolated demo records and optionally fit a local model."""
import argparse
import datetime as dt
import json
import math
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DAY = dt.timedelta(days=1)
SITES = ['Bengaluru', 'Mumbai', 'Sriperumbudur']
ACTOR = 'Synthetic mill'
FEATURES = ['Prior late rate', 'Lead days', 'Schedule slack', 'Log quantity', 'Monsoon']
def stamp(date):
    return date.isoformat() + 'T00:00:00.000Z'

def generate(a):
    rng = random.Random(a.seed)
    end = dt.date.fromisoformat(a.as_of)
    start = end - round(a.months * 365.25 / 12) * DAY
    def entity(key, **fields):
        return dict(_id=key, synthetic=True, **fields)
    materials = []
    for i, (name, price, minimum) in enumerate([
        ('Bleached hardwood pulp', 6250, 4000), ('Recycled fibre', 3200, 2000),
        ('Precipitated calcium carbonate', 1150, 500), ('Cationic starch', 4100, 160),
        ('Softwood kraft pulp', 7850, 2500), ('Sizing agent', 12100, 100)]):
        materials.append(entity(f'MAT-{i+1}', name=name, unit='kg', price=price, minimum=minimum,
          bins=[dict(site=s, onHand=0, reserved=0) for s in SITES],createdAt=stamp(start)))
    suppliers, profiles = [], {}
    for i in range(a.suppliers):
        key = f'SUP-{i+1:03}'
        offers = []
        profiles[key] = (rng.uniform(-2.9, 0.45),rng.uniform(.004,.085))
        for j in sorted(set([i%6,(i+1)%6,rng.randrange(6)])):
            m = materials[j]
            offers.append(dict(material=m['_id'],price=round(m['price']*rng.uniform(.83,1.19)),
                lead=rng.randint(4,16),minimum=max(10,m['minimum']//8),available=m['minimum']*12))
        suppliers.append(entity(key,name=f"{['Deccan','Coastal','Western','Delta','Eastern'][i%5]} Materials {i+1:03}",
            contact=f'Procurement desk {i+1}',email=f'supplier{i+1}@example.invalid',
            phone=f'+91 00000 {i+1:05}',address=f"Industrial estate {i+1}, {SITES[i%3]}",
            offers=offers, createdAt=stamp(start)))
    orders, moves = [], []
    for i in range(a.orders):
        vendor = rng.choice(suppliers)
        o = rng.choice(vendor['offers'])
        bias, defects = profiles[vendor['_id']]
        made = start + rng.randrange((end-start).days)*DAY
        rain = 6<=made.month<=9
        volume = 1.35 if made.month in (2,3,9,10) else 1
        q = round(o['minimum']*rng.uniform(2,12)*volume)
        slack = rng.randint(-2,4)
        due = made + (o['lead']+slack)*DAY
        price = round(o['price']*rng.uniform(.94,1.07)*(1.04 if rain else 1))
        risk = bias + .88*rain - .39*slack + .24*math.log(q/500)
        late = rng.random() < 1/(1+math.exp(-risk))
        arrival = max(made+DAY,due+(rng.randint(1,8) if late else -rng.randint(0,2))*DAY)
        short = rng.random()<.085
        total = round(q*rng.uniform(.75,.97)) if short else q
        parts = [(arrival,total)]
        if rng.random()<.32 and arrival>made+DAY:
            first = round(total*rng.uniform(.3,.75))
            parts = [(max(made+DAY,arrival-3*DAY),first),(arrival,total-first)]
        key=f'PO-{i+1:06}'
        site = rng.choices(SITES,[.95,.03,.02])[0]
        po=entity(key,supplier=vendor['_id'],material=o['material'],site=site,quantity=q,lead=o['lead'],
            price=price,actor=ACTOR,approvedBy=ACTOR,approvedAt=stamp(made),createdAt=stamp(made),
            due=stamp(due),receipts=[],payments=[],status='Approved')
        for j,(date,amount) in enumerate(parts):
            if date>end: continue
            r=entity(f'GR-{i}-{j}',actor=ACTOR,at=stamp(date),reference=f'DN-{i}-{j}',received=amount)
            po['receipts'].append(r)
            po['status']='Partial' if j+1<len(parts) else 'Inspection'
            if date+DAY>end:continue
            rejected=round(amount*defects*rng.uniform(.45,1.7))
            damaged=round(amount*rng.uniform(0,.016))
            accepted=amount-rejected-damaged
            when=stamp(date+DAY)
            r['inspection']=dict(actor=ACTOR,accepted=accepted,rejected=rejected,damaged=damaged,at=when)
            moves.append(entity('MV-'+r['_id'],actor=ACTOR,kind='Receipt',material=o['material'],
                  site=site,at=when,reference=r['_id'],quantity=accepted,reserved=0,createdAt=when))
            materials[int(o['material'].split('-')[1])-1]['bins'][SITES.index(site)]['onHand']+=accepted
            if j+1==len(parts):
                po.update(status='Closed',closedAt=when)
                if short:po['reason']='Synthetic short close'
                paid=date+DAY*rng.randint(5,38)
                if paid<=end:
                    value=sum(x['inspection']['accepted'] for x in po['receipts'])*price
                    po['payments'].append(entity(f'PAY-{i}',amount=value,actor=ACTOR,reference=f'TXN-{i}',at=stamp(paid)))
        orders.append(po)
    return dict(materials=materials,suppliers=suppliers,orders=orders,movements=moves)

def train(orders, path):
    import numpy as np
    import sklearn
    from sklearn.linear_model import LogisticRegression
    from sklearn.preprocessing import StandardScaler
    from sklearn.metrics import accuracy_score,roc_auc_score,precision_score,recall_score,brier_score_loss
    import hashlib
    history, samples = {}, []
    closed = sorted([o for o in orders if o['status']=='Closed'],key=lambda o:o['closedAt'])
    idx=0
    def label(po):
        return int(po['receipts'][-1]['at']>po['due'])
    for po in sorted(closed,key=lambda o:o['approvedAt']):
        when=po['approvedAt']
        while idx<len(closed) and closed[idx]['closedAt']<when:
            old=closed[idx]
            h=history.setdefault(old['supplier'],[0,0])
            h[0]+=label(old)
            h[1]+=1
            idx+=1
        late,n=history.get(po['supplier'],(0,0))
        days=(dt.date.fromisoformat(po['due'][:10])-dt.date.fromisoformat(when[:10])).days
        samples.append((when,po['closedAt'],[(late+1)/(n+3),po['lead'],days-po['lead'],
                       math.log(po['quantity']),int(6<=int(when[5:7])<=9)],label(po)))
    if len(samples)<100: raise ValueError('Need at least 100 closed orders')
    v,t=[samples[int(len(samples)*p)][0] for p in (.7,.85)]
    # Purge unresolved outcomes at each boundary. Same-day records stay together.
    sets=[[r for r in samples if lo<=r[0]<hi and r[1]<hi] for lo,hi in [('',v),(v,t),(t,'Z')]]
    def xy(rows):
        return np.array([r[2] for r in rows]),np.array([r[3] for r in rows])
    x,y=xy(sets[0])
    scaler=StandardScaler().fit(x)
    clf=LogisticRegression(random_state=0,max_iter=1000).fit(scaler.transform(x),y)
    def evaluate(rows):
        x,y=xy(rows)
        prob=clf.predict_proba(scaler.transform(x))[:,1]
        pred=prob>=.5
        return dict(n=len(y),accuracy=accuracy_score(y,pred),auc=roc_auc_score(y,prob),
            precision=precision_score(y,pred,zero_division=0),recall=recall_score(y,pred,zero_division=0),
            brier=brier_score_loss(y,prob))
    result=dict(version='late-lr-1-'+hashlib.sha256(json.dumps(samples).encode()).hexdigest()[:10],
      sklearn=sklearn.__version__,synthetic=True,features=FEATURES,mean=scaler.mean_.tolist(),
      scale=scaler.scale_.tolist(),weights=clf.coef_[0].tolist(),intercept=clf.intercept_[0],
      train=len(y),validationFrom=v,testFrom=t,validation=evaluate(sets[1]),test=evaluate(sets[2]))
    path.write_text(json.dumps(result,allow_nan=False,indent=2)+'\n')
    print(result['version'],result['train'],result['validation'],result['test'])

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--seed',type=int,default=42)
    parser.add_argument('--suppliers',type=int,default=20)
    parser.add_argument('--orders',type=int,default=1500)
    parser.add_argument('--months',type=int,default=12)
    parser.add_argument('--as-of',default=dt.datetime.now(dt.timezone.utc).date().isoformat())
    parser.add_argument('--train',action='store_true')
    parser.add_argument('--output',type=Path,default=ROOT/'server'/'.procurement-demo.json')
    a=parser.parse_args()
    if not(1<=a.suppliers<=1000 and 1<=a.orders<=20000 and 1<=a.months<=120):parser.error('Invalid counts or duration')
    data=generate(a)
    a.output.write_text(json.dumps(data,separators=(',',':')))
    if a.train:train(data['orders'],ROOT/'server/src/modules/procurement/late-model.json')
    print(f"Generated {a.suppliers} synthetic suppliers, {a.orders} POs as of {a.as_of}")

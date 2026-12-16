"""Independent dataframe cross-check against browser output, no network."""
from bars import *
from collections import Counter
f=Path(sys.argv[1] if len(sys.argv)>1 else '../field')
raw=json.load(open(f/'daily.json'));features=json.load(open(f/'features.json'))
assert set(features)==set(raw['bars'])
def wilder(x):
    x=x.dropna()
    return pd.concat([pd.Series([x.iloc[:14].mean()],index=[x.index[13]]),x.iloc[14:]]).ewm(alpha=1/14,adjust=False).mean()
errors=Counter()
def verify(t):
    start,rows=raw['bars'][t]
    a=pd.DataFrame(rows,columns=['o','h','l','c','v'])
    c,h,l,v=a.c,a.h,a.l,a.v
    r=c.pct_change();d=c.diff();gain=wilder(d.clip(lower=0));loss=wilder(-d.clip(upper=0))
    tr=pd.concat([h-l,(h-c.shift()).abs(),(l-c.shift()).abs()],axis=1).max(axis=1).iloc[1:]
    atr=wilder(tr);up=h.diff();dn=-l.diff()
    p=wilder(up.where((up>dn)&(up>0),0).iloc[1:])
    m=wilder(dn.where((dn>up)&(dn>0),0).iloc[1:])
    adx=wilder(100*(p-m).abs()/(p+m))
    def ema(n):return c.ewm(span=n,adjust=False).mean()
    mac=(ema(12)-ema(26)).iloc[25:];sig=mac.ewm(span=9,adjust=False).mean()
    flow=((2*c-h-l)/(h-l)).fillna(0)*v
    width=400*c.rolling(20).std(ddof=0)/c.rolling(20).mean()
    stoch=100*(c-l.rolling(14).min())/(h.rolling(14).max()-l.rolling(14).min())
    z=features[t]
    checks=dict(plusDI=100*p/atr,minusDI=100*m/atr,atr=atr,atrPct=100*atr/c,adx=adx,ema8=ema(8),ema21=ema(21),rsi=100*gain/(gain+loss),macd=mac,signal=sig,hist=mac-sig,width=width,rv=v/v.rolling(50).mean(),obv=(np.sign(d)*v).cumsum(),adl=flow.cumsum(),cmf=flow.rolling(20).sum()/v.rolling(20).sum(),stoch=stoch,stochD=stoch.rolling(3).mean(),down=100*np.sqrt(252*r.clip(upper=0).pow(2).rolling(63).mean()),dd=100*(c/c.rolling(252).max()-1),skip=100*(c.shift(21)/c.shift(252)-1),acc=100*c.pct_change(63).diff(63),dollars=(c*v).rolling(50).mean(),ud=v.where(d>0,0).rolling(20).sum()/v.where(d<0,0).rolling(20).sum())
    for n in [20,50,100,200]:checks['sma'+str(n)]=c.rolling(n).mean()
    for n in [20,63,252]:checks['vol'+str(n)]=100*np.sqrt(252)*r.rolling(n).std()
    for n in [10,21,63,126,252]:checks['roc'+str(n)]=100*c.pct_change(n)
    checks['squeeze']=checks['vol20']/checks['vol63']
    for n in [20,50,252]:
        checks['res'+str(n)]=h.shift().rolling(n).max()
        checks['sup'+str(n)]=l.shift().rolling(n).min()
    for k,s in checks.items():
        if np.isfinite(s.iloc[-1]):
            err=abs(z[k]-s.iloc[-1])/max(abs(s.iloc[-1]),1)
            assert err<1e-7,(t,k,err)
            errors[k]=max(errors[k],err)
        else:assert z.get(k)==None,(k,t)
    if len(c)>=252:assert abs(z['maxDD']-100*(c.tail(252)/c.tail(252).cummax()-1).min())<1e-8
    for k,s in [('slow',checks['sma50']-checks['sma200']),('fast',(ema(8)-ema(21)).iloc[20:])]:
        cross=s[((s>0)&(s.shift()<=0))|((s<0)&(s.shift()>=0))]
        if len(cross):assert z[k+'Event']['i']==cross.index[-1],(t,k)
        else:assert k+'Event' not in z
for t in features:verify(t)
print(len(features),len(errors),max(errors.values()))
dates=pd.Index(['a','b','c'])
a=pd.DataFrame([[1,1,1,1,0],[2,2,2,2,20],[2,2,2,2,50]],columns=['open','high','low','close','volume'],index=dates)
assert validated(a,dates)[1]==1 and len(validated(a,dates)[0])==1
assert len(validated(a.drop('b'),dates)[0])==1
a.loc['c','low']=3
assert validated(a,dates)[0].empty
for broken in [a.iloc[::-1],pd.concat([a,a])]:
    try:validated(broken,dates)
    except ValueError:continue
    raise AssertionError('ordering')
a.loc[:,:]=10
assert len(append_sessions(a.iloc[:2],a.iloc[1:],dates,'x','x'))==3
for change in [a.iloc[2:],a.iloc[1:]*2,a.iloc[1:].assign(close=[10,5],low=[10,5]),a.iloc[1:2]]:
    try:append_sessions(a.iloc[:2],change,dates,'x','x')
    except ValueError:continue
    raise AssertionError('delta should be rejected')
print('same-basis incremental overlap, revisions, split and gap checks OK')

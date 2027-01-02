/* Ethik'Coach — Analyse de foulée.
   Tout se passe sur l'appareil : la vidéo n'est jamais envoyée. Repérage du corps : MediaPipe Pose Landmarker (Google, licence Apache 2.0).
   1) EcFouleeMoteur : calculs (sans écran)   2) window.ecFoulee : écrans, rapport, PDF */
var EcFouleeMoteur = (function(){
  // Points du corps (numérotation MediaPipe)
  var EP=[11,12], CO=[13,14], PO=[15,16], HA=[23,24], GE=[25,26], CH=[27,28], TA=[29,30], OR=[31,32];
  var DEG = 180/Math.PI;
  function num(a){ return a.filter(function(x){ return x!==null && isFinite(x); }); }
  function med(a){ a=num(a).sort(function(x,y){return x-y}); var n=a.length; return n ? (n%2 ? a[(n-1)/2] : (a[n/2-1]+a[n/2])/2) : null; }
  function pct(a,q){ a=num(a).sort(function(x,y){return x-y}); return a.length ? a[Math.min(a.length-1,Math.max(0,Math.round(q*(a.length-1))))] : null; }
  function moy(a){ a=num(a); return a.length ? a.reduce(function(s,x){return s+x},0)/a.length : null; }
  function d2(a,b){ return Math.hypot(a.x-b.x,a.y-b.y); }
  function mil(a,b){ return {x:(a.x+b.x)/2,y:(a.y+b.y)/2}; }
  function angle(a,b,c){ var u={x:a.x-b.x,y:a.y-b.y},v={x:c.x-b.x,y:c.y-b.y},n=Math.hypot(u.x,u.y)*Math.hypot(v.x,v.y); return n ? Math.acos(Math.max(-1,Math.min(1,(u.x*v.x+u.y*v.y)/n)))*DEG : null; }
  function lisse(a,r){ if(r<1) return a.slice(); return a.map(function(_,i){ var s=0,p=0; for(var k=-r;k<=r;k++){ var v=a[i+k]; if(v===undefined) continue; var w=r+1-Math.abs(k); s+=v*w; p+=w; } return s/p; }); }

  // Remet les images sur une grille régulière (trous courts comblés) ; renvoie le plus long passage continu
  function grille(F){
    var ok=F.filter(function(f){return f.p}); if(ok.length<12) return null;
    var dts=[]; for(var i=1;i<F.length;i++) dts.push(F[i].t-F[i-1].t);
    var dt=med(dts), runs=[], cur=[ok[0]];
    for(i=1;i<ok.length;i++){ if(ok[i].t-ok[i-1].t>Math.max(5.5*dt,0.12)){ runs.push(cur); cur=[]; } cur.push(ok[i]); }
    runs.push(cur); runs.sort(function(a,b){return (b[b.length-1].t-b[0].t)-(a[a.length-1].t-a[0].t)});
    var R=runs[0].map(function(z){return {t:z.t,p:z.p.slice()}}), t0=R[0].t, n=Math.floor((R[R.length-1].t-t0)/dt+1e-6)+1, out=[], j=0, mel=demele(R);
    for(i=0;i<n;i++){ var t=t0+i*dt; while(j<R.length-2&&R[j+1].t<=t) j++; var A=R[j],B=R[Math.min(j+1,R.length-1)],q=B.t>A.t?Math.max(0,Math.min(1,(t-A.t)/(B.t-A.t))):0;
      out.push({t:t,p:A.p.map(function(a,k){ var b=B.p[k]; return {x:a.x+(b.x-a.x)*q,y:a.y+(b.y-a.y)*q,v:Math.min(a.v,b.v)}; })}); }
    return {dt:dt,F:out,mel:mel,brut:R};
  }
  // Période du cycle (deux appuis) par autocorrélation
  function periode(s,dt,min,max){
    var n=s.length,m=moy(s); s=s.map(function(x){return x-m});
    var e=0; s.forEach(function(x){e+=x*x}); if(!e) return null; e/=n;
    var L=[],a=Math.max(2,Math.floor(min/dt)),b=Math.min(Math.floor(n*0.62),Math.ceil(max/dt));
    for(var k=a-1;k<=b+1;k++){ var c=0,q=0; for(var i=0;i+k<n;i++){ c+=s[i]*s[i+k]; q++; } L[k]=q?c/q/e:0; }
    var best=0; for(k=a;k<=b;k++) if(L[k]>best) best=L[k];
    if(best<0.25) return null;
    for(k=a;k<=b;k++) if(L[k]>=0.82*best&&L[k]>=L[k-1]&&L[k]>=L[k+1]){ var y0=L[k-1],y1=L[k],y2=L[k+1],o=(y0-2*y1+y2)?0.5*(y0-y2)/(y0-2*y1+y2):0; return {T:(k+o)*dt,q:y1}; }
    return null;
  }

  // L'IA confond parfois jambe gauche et jambe droite d'une image à l'autre : on retrouve la suite la plus fluide (Viterbi sur l'accélération), puis on garde l'étiquette majoritaire
  var JG=[25,27,29,31], JD=[26,28,30,32];
  function demele(f){
    // Au croisement des jambes, « croiser » et « rebondir » se ressemblent : changer d'étiquette coûte, sauf si le saut est franc
    var LJ=med(f.map(function(z){return Math.max(d2(z.p[23],z.p[25])+d2(z.p[25],z.p[27]),d2(z.p[24],z.p[26])+d2(z.p[26],z.p[28]))})), PEN=LJ;
    var n=f.length; if(n<4) return 0;
    function pt(i,s,c,k){ var p=f[i].p, a=p[(c^s)?JD[k]:JG[k]], h=mil(p[23],p[24]); return {x:a.x-h.x,y:a.y-h.y}; }
    function cout(i,s0,s1,s2){ var t=0; for(var c=0;c<2;c++) for(var k=0;k<4;k++){ var a=pt(i-2,s0,c,k),b=pt(i-1,s1,c,k),d=pt(i,s2,c,k); t+=Math.hypot(d.x-2*b.x+a.x,d.y-2*b.y+a.y)+0.35*Math.hypot(d.x-b.x,d.y-b.y); } return t+(s1!==s2?PEN:0)+(s2?0.03*LJ:0); }
    var V=[0,0,0,0],B=[],i,s0,s1,s2;            // état = (s1,s2)
    for(i=2;i<n;i++){ var N=[1e9,1e9,1e9,1e9],b=[0,0,0,0]; for(s0=0;s0<2;s0++)for(s1=0;s1<2;s1++)for(s2=0;s2<2;s2++){ var c=V[s0*2+s1]+cout(i,s0,s1,s2); if(c<N[s1*2+s2]){N[s1*2+s2]=c;b[s1*2+s2]=s0} } V=N; B[i]=b; }
    var e=0; for(i=1;i<4;i++) if(V[i]<V[e]) e=i;
    var S=[]; for(i=n-1;i>=2;i--){ S[i]=e&1; var p0=B[i][e]; e=p0*2+(e>>1); } S[1]=e&1; S[0]=e>>1;
    var nb=S.reduce(function(a,x){return a+x},0); if(nb>n/2){ S=S.map(function(x){return 1-x}); nb=n-nb; }
    S.forEach(function(x,i){ if(x) for(var k=0;k<4;k++){ var p=f[i].p,q=p[JG[k]]; p[JG[k]]=p[JD[k]]; p[JD[k]]=q; } });
    return nb/n;
  }

  function analyse(F,o){
    // F : [{t (s dans la vidéo), p:[33 points {x,y,v}] ou null}], x et y dans la même unité. o : {vue:'profil'|'dos', taille (cm), vitesse (km/h ou null), ralenti (0 = automatique)}
    var tot=F.length, vus=F.filter(function(f){return f.p}).length;
    if(vus<Math.max(12,tot*0.3)) return {err:'corps'};
    var G=grille(F); if(!G||G.F.length<16) return {err:'corps'};
    var dt=G.dt, f=G.F, n=f.length, i, r=dt<0.022?2:dt<0.028?1:0;
    var P=[]; for(var k=0;k<33;k++){ var X=lisse(f.map(function(z){return z.p[k].x}),r),Y=lisse(f.map(function(z){return z.p[k].y}),r); P[k]=X.map(function(x,i){return {x:x,y:Y[i],v:f[i].p[k].v}}); }
    var hm=f.map(function(_,i){return mil(P[23][i],P[24][i])}), sm=f.map(function(_,i){return mil(P[11][i],P[12][i])});
    var tronc=med(f.map(function(_,i){return d2(hm[i],sm[i])})), larg=med(f.map(function(_,i){return Math.abs(P[11][i].x-P[12][i].x)}))/tronc;
    var vueVue=larg>0.5?'dos':larg<0.36?'profil':null, vue=o.vue;
    var out={vue:vue,vueVue:vueVue,av:[]};
    if(vueVue&&vueVue!==vue) return {err:'vue',vueVue:vueVue};
    var jambe=[0,1].map(function(c){return pct(f.map(function(_,i){return d2(P[HA[c]][i],P[GE[c]][i])+d2(P[GE[c]][i],P[CH[c]][i])}),0.85)}), L=Math.max(jambe[0],jambe[1]);
    var cm=0.491*(o.taille||172)/L;      // cuisse + jambe = 49,1 % de la taille (Winter)
    var dir=1;
    if(vue==='profil'){ dir=Math.sign(med(f.map(function(_,i){return P[31][i].x-P[29][i].x+P[32][i].x-P[30][i].x})))||1; }
    var vis=[0,1].map(function(c){return moy(f.map(function(_,i){return (P[GE[c]][i].v+P[CH[c]][i].v+P[HA[c]][i].v)/3}))});
    var pres=dir<0?0:1;   // un coureur qui va vers la gauche de l'image montre son côté gauche

    // Cycle
    var sig=f.map(function(_,i){return vue==='profil'?(P[CH[0]][i].x-P[CH[1]][i].x):(P[CH[0]][i].y-P[CH[1]][i].y)});
    var per=periode(sig,dt,0.42,Math.min(9,n*dt*0.62)); if(!per) return {err:'cycle'};
    var R=o.ralenti||0, brut=120/per.T;
    if(!R){ R=1; if(brut<98){ var bd=9; [1,2,4,8].forEach(function(z){ var e=Math.abs(Math.log(brut*z/168)); if(e<bd){bd=e;R=z} }); } }
    var T=per.T/R, dtr=dt/R, cad=120/T;
    out.ralenti=R; out.ralentiAuto=!o.ralenti&&R>1;

    // Appuis : pied au plus bas ; de profil, il recule aussi par rapport au bassin
    var tend=lisse(hm.map(function(p){return p.y}),Math.max(1,Math.round(per.T/dt/2)));   // mouvement lent de la caméra
    var W=Math.max(3,Math.round(0.8*per.T/dt)), ap=[[],[]];
    [0,1].forEach(function(c){
      var y=f.map(function(_,i){return Math.max(P[TA[c]][i].y,P[OR[c]][i].y)-tend[i]});
      var sol=y.map(function(_,i){return pct(y.slice(Math.max(0,i-W),i+W+1),0.93)});
      var h=y.map(function(v,i){return (sol[i]-v)/L});
      var vr=f.map(function(_,i){ var a=Math.max(0,i-1),b=Math.min(n-1,i+1); return ((P[OR[c]][b].x-hm[b].x)-(P[OR[c]][a].x-hm[a].x))*dir/((b-a)*dtr)/L; });
      var seuil=vue==='profil'?0.05:0.045, on=h.map(function(v,i){return v<seuil&&(vue!=='profil'||vr[i]<-0.6)});
      for(i=1;i<n-1;i++) if(!on[i]&&on[i-1]&&on[i+1]) on[i]=true;
      for(i=1;i<n;i++) if(on[i]&&!on[i-1]){
        var a=i; while(i<n&&on[i]) i++; var b=i-1; if(b>=n-1) break;
        var q0=h[a-1]>h[a]&&h[a-1]>seuil?(h[a-1]-seuil)/(h[a-1]-h[a]):0.5, q1=h[b+1]>h[b]&&h[b+1]>seuil?(seuil-h[b])/(h[b+1]-h[b]):0.5;
        var d=(b-a+2-q0-(1-q1))*dtr; if(d<0.09||d>0.85*T) continue;
        ap[c].push({c:c,a:a,b:b,ta:(a-1+q0)*dt,tb:(b+q1)*dt,d:d,vr:vr});
      }
    });
    var tous=ap[0].concat(ap[1]).sort(function(x,y){return x.ta-y.ta}); if(tous.length<3) return {err:'appuis'};
    out.nap=tous.length; out.ap=tous.map(function(x){return [x.c,+(f[0].t+x.ta).toFixed(3),+(f[0].t+x.tb).toFixed(3)]});
    // Contrôle : les appuis doivent alterner gauche, droite, gauche… au rythme trouvé ; sinon mieux vaut ne rien afficher qu'un chiffre faux
    var alt=0; for(i=1;i<tous.length;i++) if(tous[i].c!==tous[i-1].c&&Math.abs((tous[i].ta-tous[i-1].ta)/R-T/2)<0.2*T) alt++;
    alt/=tous.length-1; out.alt=alt; if(alt<0.6) return {err:'cycle'};
    // Cadence : autocorrélation, recoupée avec les appuis successifs du même pied
    var st=[]; ap.forEach(function(l){ for(var i=1;i<l.length;i++){ var s=(l[i].ta-l[i-1].ta)/R; if(Math.abs(s-T)<0.15*T) st.push(s); } });
    if(st.length>=3) cad=120/moy(st);
    var pas=60/cad, tcs=[0,1].map(function(c){return med(ap[c].map(function(x){return x.d}))}), tc=moy(tcs.filter(function(x){return x}));
    var M={}; function met(k,v,g,d){ if(v===null||v===undefined||!isFinite(v)) return; M[k]={v:v}; if(g!==undefined&&g!==null&&isFinite(g)) M[k].g=g; if(d!==undefined&&d!==null&&isFinite(d)) M[k].d=d; }
    met('cadence',cad);
    met('contact',tc*1000,tcs[0]&&tcs[0]*1000,tcs[1]&&tcs[1]*1000);
    if(tc<pas*1.15) met('vol',Math.max(0,(pas-tc)*1000));
    out.marche=tc>pas*1.02||cad<128;
    // Oscillation verticale du bassin, par pas, sans la dérive de la caméra
    var w=Math.max(1,Math.round(per.T/dt/2)), hy=hm.map(function(p){return p.y}), base=lisse(hy,w), osc=[];
    for(i=w;i+w<n;i+=Math.max(1,Math.round(w/2))){ var s=[]; for(k=i-Math.floor(w/2);k<=i+Math.ceil(w/2);k++) if(k>=w&&k<n-w) s.push(hy[k]-base[k]); if(s.length>=w*0.8) osc.push(Math.max.apply(null,s)-Math.min.apply(null,s)); }
    if(osc.length) met('osc',med(osc)*cm);

    function par(fn){ return [0,1].map(function(c){return med(ap[c].map(function(x){return fn(x,c)}))}); }
    function cote(k,v){ met(k,v[pres]!==null?v[pres]:v[1-pres],v[0],v[1]); }
    function milieu(x){ return Math.round((x.a+x.b)/2); }
    if(vue==='profil'){
      // Vitesse : recul du pied posé par rapport au bassin
      var vs=[]; ap[pres].concat(ap[pres].length<2?ap[1-pres]:[]).forEach(function(x){ for(var i=Math.ceil(x.a+(x.b-x.a)*0.25);i<=x.a+(x.b-x.a)*0.7;i++) vs.push(-x.vr[i]); });
      var ve=med(vs); if(ve) out.vest=ve*L*cm/100*3.6;
      out.vit=o.vitesse||out.vest||null;
      if(out.vit) met('pas',out.vit/3.6*pas*100);
      if(M.osc&&M.pas) met('ratio',M.osc.v/M.pas.v*100);
      cote('tibia',par(function(x,c){var k=P[GE[c]][x.a],a=P[CH[c]][x.a];return Math.atan2((a.x-k.x)*dir,a.y-k.y)*DEG}));
      cote('avance',par(function(x,c){return (P[CH[c]][x.a].x-hm[x.a].x)*dir*cm}));
      cote('genouPose',par(function(x,c){return 180-angle(P[HA[c]][x.a],P[GE[c]][x.a],P[CH[c]][x.a])}));
      cote('genouAppui',par(function(x,c){var m=0;for(var i=x.a;i<=x.b;i++) if(i<=x.a+(x.b-x.a)*0.75) m=Math.max(m,180-angle(P[HA[c]][i],P[GE[c]][i],P[CH[c]][i]));return m}));
      cote('genouVol',par(function(x,c){var m=0,fin=Math.min(n-1,x.b+Math.round(0.55*per.T/dt));if(fin-x.b<0.35*per.T/dt)return null;for(var i=x.b;i<=fin;i++) m=Math.max(m,180-angle(P[HA[c]][i],P[GE[c]][i],P[CH[c]][i]));return m}));
      cote('hanche',par(function(x,c){var h=P[HA[c]][x.b],k=P[GE[c]][x.b];return Math.atan2((h.x-k.x)*dir,k.y-h.y)*DEG}));
      cote('chevillePose',par(function(x,c){return angle(P[GE[c]][x.a],P[CH[c]][x.a],P[OR[c]][x.a])}));
      cote('pied',par(function(x,c){
        function an(i){return Math.atan2(P[TA[c]][i].y-P[OR[c]][i].y,(P[OR[c]][i].x-P[TA[c]][i].x)*dir)*DEG}
        var z=[];for(var i=Math.round(x.a+(x.b-x.a)*0.3);i<=x.a+(x.b-x.a)*0.55;i++) z.push(an(i)); return z.length?an(x.a)-med(z):null }));
      met('buste',med(f.map(function(_,i){return Math.atan2((sm[i].x-hm[i].x)*dir,hm[i].y-sm[i].y)*DEG})));
      var co=[0,1].map(function(c){return med(f.map(function(_,i){return angle(P[EP[c]][i],P[CO[c]][i],P[PO[c]][i])}))}); met('coude',co[pres],co[0],co[1]);
    } else {
      // De dos (ou de face) : s = +1 si la droite du coureur est à droite dans l'image
      var sg=Math.sign(med(f.map(function(_,i){return P[24][i].x-P[23][i].x})))||1, lh=med(f.map(function(_,i){return d2(P[23][i],P[24][i])}));
      function bassin(i){return Math.atan2(P[24][i].y-P[23][i].y,Math.abs(P[24][i].x-P[23][i].x))*DEG}
      function lat(i){return Math.atan2((sm[i].x-hm[i].x)*sg,hm[i].y-sm[i].y)*DEG}
      var b0=med(f.map(function(_,i){return bassin(i)})), l0=med(f.map(function(_,i){return lat(i)}));
      function bas2(x){var m=milieu(x),y=-9;for(var i=Math.ceil(x.a+(x.b-x.a)*0.25);i<=x.a+(x.b-x.a)*0.7;i++) if(hm[i].y>y){y=hm[i].y;m=i} return m}
      function deux(k,v){ met(k,moy(v),v[0],v[1]); }
      var chute=par(function(x,c){var m=-90;for(var i=Math.ceil(x.a+(x.b-x.a)*0.2);i<=x.a+(x.b-x.a)*0.75;i++) m=Math.max(m,(bassin(i)-b0)*(c?-1:1));return m}); deux('bassin',chute); if(M.bassin) M.bassin.v=Math.max.apply(null,num(chute));
      var gen=par(function(x,c){var i=bas2(x),h=P[HA[c]][i],g=P[GE[c]][i],a=P[CH[c]][i],q=(g.y-h.y)/((a.y-h.y)||1e-6),ligne=h.x+(a.x-h.x)*q,dedans=(c?-1:1)*sg*(g.x-ligne);return (180-angle(h,g,a))*(dedans>0?1:-1)}); deux('valgus',gen); if(M.valgus) M.valgus.v=Math.max.apply(null,num(gen));
      var lg=par(function(x,c){var i=bas2(x);return (c?1:-1)*sg*(P[CH[c]][i].x-hm[i].x)/lh*100}); deux('ligne',lg); if(M.ligne) M.ligne.v=Math.min.apply(null,num(lg));
      var la=par(function(x,c){var i=bas2(x);return Math.abs(lat(i)-l0)}); deux('busteLat',la); if(M.busteLat) M.busteLat.v=Math.max.apply(null,num(la));
      out.vit=o.vitesse||null;
    }
    if(tcs[0]&&tcs[1]&&ap[0].length>1&&ap[1].length>1) met('symetrie',Math.abs(tcs[0]-tcs[1])/tc*100);

    // Images clés : appui au milieu de la séquence, côté proche (profil)
    var c=vue==='profil'?pres:0, l=ap[c].length?ap[c]:ap[1-c], x=l[Math.floor((l.length-1)/2)], x2=(ap[1-c].length?ap[1-c]:l), y2=x2[Math.floor((x2.length-1)/2)];
    function tps(i){return f[Math.max(0,Math.min(n-1,i))].t}
    out.cles=vue==='profil'?[['pose','Pose du pied',tps(x.a)],['appui','Plein appui',tps(milieu(x))],['poussee','Poussée',tps(x.b)],['retour','Retour de jambe',tps(x.b+Math.round(0.3*per.T/dt))]]
      :[['g','Appui gauche',tps(bas2(ap[0].length?ap[0][Math.floor((ap[0].length-1)/2)]:x))],['d','Appui droit',tps(bas2(ap[1].length?ap[1][Math.floor((ap[1].length-1)/2)]:y2))]];
    out.M=M; out.mel=G.mel; out.brut=G.brut; out.pres=pres; out.dir=dir; out.cm=cm; out.ips=1/dtr;
    var couv=vus/tot, pts=0; pts+=out.ips>=100?2:out.ips>=45?1.5:0.5; pts+=tous.length>=10?2:tous.length>=6?1:0; pts+=couv>0.9?1:couv>0.7?0.5:0; pts+=vis[pres]>0.8?1:0.3;
    out.fiab=alt<0.8?'faible':pts>=5?'bonne':pts>=3.2?'moyenne':'faible';
    if(alt<0.8) out.av.push('Certains appuis sont mal repérés : vérifie les positions clés et refais une vidéo si elles sont décalées.');
    if(out.ips<45) out.av.push('La vidéo est à '+Math.round(out.ips)+' images par seconde : les temps d’appui et de vol sont approximatifs. Filme en 60 images par seconde ou au ralenti.');
    if(tous.length<8) out.av.push('Seulement '+tous.length+' appuis analysés : vise 8 à 10 secondes de course.');
    if(couv<0.8) out.av.push('Le coureur est perdu sur une partie de la vidéo : cadre-le en entier, de la tête aux pieds.');
    if(out.marche) out.av.push('Cela ressemble à de la marche ou à une allure très lente : les repères sont faits pour la course.');
    if(!o.taille) out.av.push('Taille non renseignée : les distances en centimètres sont calculées pour 1,72 m.');
    return out;
  }
  return {analyse:analyse,angle:angle};
})();

/* ================= Écrans ================= */
(function(){
  if(window.ecFoulee) return;
  var BASE='', CACHE='ethikcoach-v3', VIA='1';   // VIA : à augmenter si les fichiers de l'IA changent
  var M=EcFouleeMoteur, W=null, LM=null, SES=null, stop=false;
  function E(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]}); }
  function $(s){ return W.querySelector(s); }
  function fr(v,d){ return Number(v).toFixed(d||0).replace('.',',').replace('-','−'); }
  function dort(ms){ return new Promise(function(r){setTimeout(r,ms)}); }
  function I(p,s){ return '<svg viewBox="0 0 24 24" width="'+(s||22)+'" height="'+(s||22)+'" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+'</svg>'; }
  var IC={ret:'<path d="M15 5l-7 7 7 7"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',cam:'<rect x="3" y="7" width="13" height="11" rx="2.5"/><path d="M16 11l5-3v9l-5-3"/>',gal:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M4 17l5-5 4 4 3-3 4 4"/><circle cx="15.5" cy="9" r="1.3"/>',
    play:'<path d="M8 5l11 7-11 7z"/>',pause:'<path d="M8 5v14M16 5v14"/>',pdf:'<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14"/>',cmp:'<path d="M8 4v16M16 4v16M4 8l4-4 4 4M12 16l4 4 4-4"/>',del:'<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
    run:'<circle cx="15" cy="4.5" r="1.9"/><path d="M12.8 8.2l-3.3 5 3.6 2.3-.8 5M12.8 8.2l3 2.7 3.2-.3M12.5 8.3L8.4 9.2 7 12M9.5 13.2L7.6 16.5H4"/>'};

  // ---------- Repères (modifiables ici) ----------
  // bon : plage visée ; lim : valeur où la note tombe à 50 ; jauge : bornes de l'affichage ; p : poids dans la note
  function reperes(v){   // v : vitesse en km/h ; cadence et temps d'appui en dépendent
    var q=v?Math.max(7,Math.min(20,v)):10, c=Math.round(152+(q-7)*2.2), t=Math.round(355-9.5*q);
    return {
      cadence:{n:'Cadence',u:'pas/min',s:'rythme',bon:[c,c+28],lim:[c-20,c+55],j:[130,220],p:2,d:0,bas:'Cadence basse pour cette allure : des pas plus courts et plus fréquents réduisent le freinage.',haut:'Cadence très haute pour cette allure : vérifie que les pas ne sont pas trop piétinés.',ok:'Rythme adapté à l’allure.'},
      contact:{n:'Temps d’appui',u:'ms',s:'rythme',bon:[140,t+15],lim:[90,t+75],j:[120,380],p:1.5,d:0,haut:'Le pied reste longtemps au sol : travaille le pied réactif et les mollets.',bas:'Appui très bref : à vérifier sur une vidéo à 60 images par seconde.',ok:'Pied réactif pour cette allure.'},
      vol:{n:'Temps de vol',u:'ms',s:'rythme',j:[0,220],d:0},
      pas:{n:'Longueur de pas',u:'cm',s:'rythme',j:[50,200],d:0},
      osc:{n:'Oscillation verticale',u:'cm',s:'posture',bon:[4,9.5],lim:[1,14],j:[2,16],p:1.5,d:1,haut:'Beaucoup de rebond : une partie de l’énergie part vers le haut.',bas:'Très peu de rebond : la foulée est peut-être écrasée.',ok:'Rebond contenu.'},
      buste:{n:'Inclinaison du buste',u:'°',s:'posture',bon:[3,13],lim:[-4,22],j:[-8,28],p:1.5,d:0,bas:'Buste trop droit ou en arrière : penche-toi depuis les chevilles, pas depuis la taille.',haut:'Buste très penché : grandis-toi et garde le bassin sous les épaules.',ok:'Légère inclinaison vers l’avant.'},
      coude:{n:'Angle du coude',u:'°',s:'posture',bon:[65,110],lim:[40,145],j:[40,160],p:0.7,d:0,haut:'Bras trop ouverts : garde les coudes autour de 90°.',bas:'Bras très fermés : relâche les épaules et les mains.',ok:'Bras compacts et relâchés.'},
      tibia:{n:'Tibia à la pose du pied',u:'°',s:'appui',bon:[-6,8],lim:[-16,18],j:[-15,25],p:2,d:0,haut:'Le pied se pose loin devant le genou : c’est l’attaque en avant du corps (overstride), qui freine.',bas:'Le pied se pose très en arrière du genou.',ok:'Tibia presque vertical : le pied se pose sous le genou.'},
      avance:{n:'Pied en avant du bassin',u:'cm',s:'appui',bon:[5,30],lim:[-15,48],j:[0,55],p:1.5,d:0,haut:'Appui loin devant le bassin : cherche à poser le pied plus près de toi.',bas:'Appui très proche du bassin.',ok:'Appui proche du centre de gravité.'},
      pied:{n:'Attaque du pied',u:'°',s:'appui',j:[-25,35],d:0},
      genouPose:{n:'Flexion du genou à la pose',u:'°',s:'appui',bon:[10,30],lim:[0,45],j:[0,50],p:1,d:0,bas:'Jambe presque tendue à la pose : le choc est moins amorti.',haut:'Genou très fléchi dès la pose.',ok:'Genou souple à la réception.'},
      genouAppui:{n:'Flexion du genou en plein appui',u:'°',s:'cycle',bon:[32,52],lim:[18,68],j:[15,75],p:1,d:0,haut:'Le genou s’écrase à l’appui : renforce quadriceps et fessiers.',bas:'Peu d’amorti à l’appui.',ok:'Amorti contrôlé.'},
      hanche:{n:'Extension de hanche à la poussée',u:'°',s:'cycle',bon:[16,38],lim:[4,55],j:[0,50],p:1.5,d:0,bas:'La jambe pousse peu vers l’arrière : mobilité de hanche et fessiers à travailler.',haut:'Très grande extension : surveille la cambrure.',ok:'Bonne poussée vers l’arrière.'},
      genouVol:{n:'Flexion du genou en retour',u:'°',s:'cycle',bon:[q<10?75:85,135],lim:[50,155],j:[40,150],p:1,d:0,bas:'Talon bas au retour : la jambe revient longue, donc plus lourde.',haut:'Talon très haut au retour.',ok:'Retour de jambe fluide.'},
      bassin:{n:'Chute du bassin',u:'°',s:'stabilite',bon:[-3,5],lim:[-10,11],j:[0,14],p:2,d:1,haut:'Le bassin s’affaisse du côté de la jambe en l’air : moyen fessier à renforcer.',ok:'Bassin stable.'},
      valgus:{n:'Genou vers l’intérieur',u:'°',s:'stabilite',bon:[-9,7],lim:[-20,16],j:[-10,22],p:2,d:0,haut:'Le genou rentre à l’appui : contrôle de hanche à travailler.',bas:'Le genou part vers l’extérieur.',ok:'Genou bien aligné.'},
      ligne:{n:'Pose par rapport à l’axe',u:'%',s:'stabilite',bon:[-8,60],lim:[-45,100],j:[-60,100],p:1,d:0,bas:'Les pieds croisent la ligne du milieu : écarte très légèrement tes appuis.',haut:'Appuis larges.',ok:'Appuis proches de l’axe, sans croiser.'},
      busteLat:{n:'Bascule latérale du buste',u:'°',s:'stabilite',bon:[0,5],lim:[-9,12],j:[0,16],p:1,d:1,haut:'Le buste penche côté appui : souvent une compensation de la hanche.',ok:'Buste stable.'},
      symetrie:{n:'Écart gauche / droite (temps d’appui)',u:'%',s:'rythme',bon:[0,8],lim:[-1,22],j:[0,30],p:0,d:0,haut:'Écart entre les deux appuis : à confirmer avec une deuxième vidéo.',ok:'Appuis équilibrés.'}
    };
  }
  var SEC={rythme:'Rythme',posture:'Posture',appui:'Pose du pied',cycle:'Cycle de jambe',stabilite:'Stabilité et alignement'};
  function note(d,v){ if(!d.bon) return null; if(v>=d.bon[0]&&v<=d.bon[1]) return 100; var h=v>d.bon[1], e=h?(v-d.bon[1])/(d.lim[1]-d.bon[1]):(d.bon[0]-v)/(d.bon[0]-d.lim[0]); return Math.max(20,Math.round(100-50*e)); }
  function niv(n){ return n===null?['','']:n>=85?['ok','Dans le repère']:n>=60?['mi','À surveiller']:['ko','À travailler']; }
  function pied(v){ return v>8?'Talon':v<-1.6?'Avant-pied':'Médio-pied'; }

  // ---------- Exercices de la bibliothèque et gammes, par point à travailler ----------
  var EXO={p19:'Extension des mollets',p50:'Montées sur pointes unipodales',n41:'Réceptions de sauts stabilisées',p37:'Pont fessier unilatéral',q28:'Donkey kick jambe tendue',p4:'Gainage planche',p5:'Superman — extension dorsale au sol',p14:'Bird dog',p15:'Dead bug',p22:'Squat bulgare (fente bulgare)',p6:'Chaise contre un mur',p20:'Montées sur chaise (step up)',p47:'Squat unipodal avec touche au sol',p49:'Pont glissé (slider curl)',ra19:'Talon vers la fesse, debout',p43:'Touche au sol en appui unipodal',p44:'Flamant rose (genou levé maintenu)',p16:'Clamshell (palourde)',p18:'Fire hydrant',p9:'Gainage latéral',p46:'Rotation du tronc en appui unipodal',q5:'Gainage latéral dynamique',p33:'Patineur (skater)',p45:'Pas chassés lents, stabilisés',p51:'Dead Lift 1J'};
  var PLAN={
    'cadence-':{g:'Course au métronome : cadence actuelle + 5 %, 6 × 1 min, récup 1 min en footing.',x:['p19','p50','p44']},
    'contact+':{g:'Sautillements chevilles raides puis corde à sauter : 6 × 20 s.',x:['p50','n41','p19']},
    'osc+':{g:'Courir « sous un plafond bas » : 6 × 30 s en gardant la tête à hauteur constante.',x:['p4','p19','n41']},
    'buste-':{g:'Départs en déséquilibre : se pencher depuis les chevilles et laisser partir la course, 8 × 20 m.',x:['p4','p15','p44']},
    'buste+':{g:'Lignes droites « grand, fil au-dessus de la tête » : 6 × 80 m.',x:['p5','p14','p51']},
    'coude+':{g:'Course avec coudes fermés à 90°, mains qui frôlent les hanches : 6 × 30 s.',x:['p14']},
    'coude-':{g:'Alterner 20 s de bras relâchés et 40 s de course normale, 5 fois.',x:['p14']},
    'tibia+':{g:'Montées de genoux basses et rapides, pose du pied sous le bassin : 6 × 20 m, puis cadence + 5 %.',x:['p51','p44','p37']},
    'avance+':{g:'Course en légère côte : 8 × 20 s, la pente ramène le pied sous le bassin.',x:['p51','p37','p44']},
    'genouPose-':{g:'Footing « silencieux » : 5 × 1 min en faisant le moins de bruit possible à la pose.',x:['p22','n41','p20']},
    'genouAppui+':{g:'Descentes douces contrôlées, petits pas : 6 × 20 s.',x:['p22','p6','p20']},
    'hanche-':{g:'Foulées bondissantes en côte : 6 × 15 s, pousser loin derrière.',x:['p37','q28','p22']},
    'genouVol-':{g:'Talons-fesses, genou légèrement devant : 6 × 20 m, puis ligne droite.',x:['ra19','p49','p51']},
    'bassin+':{g:'Marche genou levé, bassin à l’horizontale : 4 × 20 m.',x:['p16','p9','p43','p18']},
    'valgus+':{g:'Squats sur une jambe devant un miroir, genou dans l’axe du pied : 3 × 6.',x:['p47','p16','p20']},
    'ligne-':{g:'Courir de part et d’autre d’une ligne au sol sans la toucher : 6 × 60 m.',x:['p33','p45','p18']},
    'busteLat+':{g:'Course mains croisées sur la poitrine : 6 × 20 s, buste immobile.',x:['q5','p9','p46']}
  };
  function bilan(r){   // notes, points à travailler, exercices
    var D=reperes(r.vit), L=[], s=0, p=0, S={};
    Object.keys(D).forEach(function(k){ var m=r.M[k]; if(!m) return; var d=D[k], n=note(d,m.v); L.push({k:k,d:d,m:m,n:n,haut:d.bon&&m.v>d.bon[1]}); if(n!==null&&d.p){ s+=n*d.p; p+=d.p; (S[d.s]=S[d.s]||[0,0])[0]+=n*d.p; S[d.s][1]+=d.p; } });
    Object.keys(S).forEach(function(k){S[k]=Math.round(S[k][0]/S[k][1])});
    var pts=L.filter(function(x){return x.n!==null&&x.d.p&&x.n<85}).sort(function(a,b){return (a.n-100)*a.d.p-(b.n-100)*b.d.p}).slice(0,3);
    var ex=[], gm=[]; pts.forEach(function(x){ var q=PLAN[x.k+(x.haut?'+':'-')]; if(!q) return; if(gm.indexOf(q.g)<0) gm.push(q.g); }); 
    for(var t=0;t<4;t++) pts.forEach(function(x){ var q=PLAN[x.k+(x.haut?'+':'-')]; if(q&&q.x[t]&&ex.indexOf(q.x[t])<0&&ex.length<6) ex.push(q.x[t]); });
    return {L:L,note:p?Math.round(s/p):null,S:S,pts:pts,ex:ex,gm:gm};
  }

  // ---------- Mémoire de l'appareil ----------
  var DB=null;
  function db(){ if(DB) return DB; DB=new Promise(function(ok,ko){ var q=indexedDB.open('ec_foulee',1); q.onupgradeneeded=function(){q.result.createObjectStore('a',{keyPath:'id'})}; q.onsuccess=function(){ok(q.result)}; q.onerror=function(){DB=null;ko(q.error)}; }); return DB; }
  function tx(mode,fn){ return db().then(function(b){ return new Promise(function(ok,ko){ var t=b.transaction('a',mode), q=fn(t.objectStore('a')); t.oncomplete=function(){ok(q&&q.result)}; t.onerror=t.onabort=function(){ko(t.error)}; }); }); }
  function liste(){ return tx('readonly',function(s){return s.getAll()}).then(function(l){return (l||[]).sort(function(a,b){return b.id-a.id})}).catch(function(){return []}); }
  function lire(id){ return tx('readonly',function(s){return s.get(id)}); }
  function garder(a){ return tx('readwrite',function(s){return s.put(a)}); }

  // ---------- Intelligence artificielle : 23 Mo au premier usage, puis gardés pour le hors connexion ----------
  var POIDS={'foulee-wasm.bin':13793926,'foulee-modele.bin':9398198};
  function fichier(nom,type,prog){
    var u=BASE+nom+'?v='+VIA;
    function corps(r){ if(!r.ok) throw new Error('fichier '+nom); if(!r.body||!r.body.getReader) return r.arrayBuffer();
      var rd=r.body.getReader(),b=[],n=0; return (function lis(){ return rd.read().then(function(x){ if(x.done){ return new Blob(b).arrayBuffer(); } b.push(x.value); n+=x.value.length; prog(nom,n); return lis(); }); })(); }
    var c0=window.caches?caches.open(CACHE).catch(function(){return null}):Promise.resolve(null);
    return c0.then(function(c){ return (c?c.match(u):Promise.resolve(null)).then(function(h){ if(h) return h.arrayBuffer(); return fetch(u).then(corps).then(function(b){ if(POIDS[nom]&&b.byteLength!==POIDS[nom]) throw new Error('fichier '+nom+' incomplet'); if(c) c.put(u,new Response(b.slice(0),{headers:{'Content-Type':type}})).catch(function(){}); return b; }); }); });
  }
  function charge(etat){
    if(LM) return LM;
    var v={}; function prog(n,x){ v[n]=x; var s=0; for(var k in v) s+=v[k]; etat('Préparation de l’analyse (une seule fois)',Math.min(1,s/23192124)); }
    LM=Promise.all([fichier('foulee-wasm.js','text/javascript',function(){}),fichier('foulee-wasm.bin','application/wasm',prog),fichier('foulee-modele.bin','application/octet-stream',prog),fichier('foulee-ia.js','text/javascript',function(){})]).then(function(f){
      function url(b,t){return URL.createObjectURL(new Blob([b],{type:t}))}
      return import(url(f[3],'text/javascript')).then(function(m){ return m.PoseLandmarker.createFromOptions({wasmLoaderPath:url(f[0],'text/javascript'),wasmBinaryPath:url(f[1],'application/wasm')},{baseOptions:{modelAssetBuffer:new Uint8Array(f[2]),delegate:'CPU'},runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:0.4,minPosePresenceConfidence:0.4,minTrackingConfidence:0.5}); });
    }).catch(function(e){ LM=null; throw e; });
    return LM;
  }

  // ---------- Lecture de la vidéo image par image ----------
  var horloge=1;
  function vaA(v,t){ return new Promise(function(ok){ var f=false; function fin(){ if(!f){f=true;v.removeEventListener('seeked',fin);setTimeout(ok,30)} } v.addEventListener('seeked',fin); v.currentTime=t; setTimeout(fin,2500); }); }
  function lecture(v,lm,a,b,etat){
    var c=document.createElement('canvas'), k=Math.min(1,1920/Math.max(v.videoWidth,v.videoHeight)); c.width=Math.round(v.videoWidth*k); c.height=Math.round(v.videoHeight*k);
    var x=c.getContext('2d',{willReadFrequently:true}), F=[], der=-1, ar=c.width/c.height, ap=$('#flApercu'), ax=ap.getContext('2d'), t0=horloge, zone=null;
    ap.width=Math.round(480*Math.min(1,ar)); ap.height=Math.round(ap.width/ar);
    // Le coureur est petit dans l'image (il traverse le champ) : on recadre autour de lui, avec de la marge
    function voir(t){
      if(t<=der+0.002) return; der=t; x.drawImage(v,0,0,c.width,c.height);
      var d0=performance.now(), ts=Math.max(horloge+1,Math.round(t0+(t-a)*1000)+1); horloge=ts;
      var r=lm.detectForVideo(c,ts).landmarks[0], p=null;
      if(r) p=r.map(function(q){return {x:q.x*ar,y:q.y,v:q.visibility===undefined?1:q.visibility}});
      F.push({t:t,p:p}); if(r){r.close&&r.close()}
      cout=cout?cout*0.8+(performance.now()-d0)*0.2:(performance.now()-d0);
      if(F.length%3===1){ ax.drawImage(c,0,0,ap.width,ap.height); if(p) squelette(ax,p,ap.height,0,0,2); etat('Analyse du mouvement',(t-a)/(b-a)); }
    }
    var cout=0;
    function parImages(de,pas){ return (function suite(t){ if(stop) return Promise.reject(new Error('stop')); if(t>=b-0.005) return Promise.resolve(); return vaA(v,t).then(function(){ voir(t); return suite(t+pas); }); })(de); }
    return vaA(v,a).then(function(){
      voir(a); voir(a+0.003); F=[F[0]]; cout=0; der=a;
      if(!v.requestVideoFrameCallback) return parImages(a+1/30,Math.max(1/30,(b-a)/420));
      // Lecture lente : assez lente pour que chaque image soit analysée
      return new Promise(function(ok,ko){
        var vu=performance.now(), fini=false, ec=[], dm=null;
        function fin(e){ if(fini) return; fini=true; clearInterval(iv); v.pause(); v.playbackRate=1; e?ko(e):ok(); }
        function img(now,m){ if(fini) return; vu=performance.now(); if(stop) return fin(new Error('stop'));
          var t=m.mediaTime; if(t>=b||v.ended) return fin();
          if(dm!==null&&t>dm) ec.push(t-dm); dm=t;
          try{ voir(t); }catch(e){ return fin(e); }
          if(F.length%6===0&&ec.length>4){ var i=ec.slice(-30).sort(function(p,q){return p-q})[0], rt=Math.max(0.0625,Math.min(1,i*1000/(cout*1.7+6))); if(Math.abs(rt-v.playbackRate)>0.04) try{ v.playbackRate=rt; }catch(e){} }
          v.requestVideoFrameCallback(img); }
        v.requestVideoFrameCallback(img); v.muted=true; try{ v.playbackRate=0.2; }catch(e){}
        var iv=setInterval(function(){ if(v.ended) return fin(); if(performance.now()-vu>4000){ fini=true; clearInterval(iv); v.pause(); v.playbackRate=1; parImages(Math.max(a+1/30,der+1/30),1/30).then(ok,ko); } },300);
        var pl=v.play(); if(pl&&pl.catch) pl.catch(function(){ if(!fini){ fini=true; clearInterval(iv); parImages(a+1/30,1/30).then(ok,ko); } });
      });
    }).then(function(){ return F; });
  }

  // ---------- Squelette ----------
  var OS=[[11,13],[13,15],[12,14],[14,16],[11,12],[23,24],[11,23],[12,24],[23,25],[25,27],[27,29],[29,31],[27,31],[24,26],[26,28],[28,30],[30,32],[28,32]];
  function squelette(x,p,h,ox,oy,e,pres){   // h : hauteur de l'image en pixels ; ox, oy : décalage du recadrage
    function P(i){return [p[i].x*h-ox,p[i].y*h-oy]}
    x.lineCap='round'; x.lineJoin='round';
    [0,1].forEach(function(tour){ OS.forEach(function(o){ var g=o[0]%2, c=o[0]===11&&o[1]===12||o[0]===23&&o[1]===24?'#fff':g?'#B6E34A':'#FFB547'; var a=P(o[0]),b=P(o[1]); x.beginPath(); x.moveTo(a[0],a[1]); x.lineTo(b[0],b[1]); x.lineWidth=tour?e:e+2.5; x.strokeStyle=tour?c:'rgba(10,25,18,.75)'; x.stroke(); }); });
    [11,12,23,24,25,26,27,28].forEach(function(i){ var a=P(i); x.beginPath(); x.arc(a[0],a[1],e*1.15,0,7); x.fillStyle='#fff'; x.fill(); x.lineWidth=1.2; x.strokeStyle='#12382a'; x.stroke(); });
  }
  function trouve(F,t){ var b=null,d=9; F.forEach(function(f){ if(f.p){ var e=Math.abs(f.t-t); if(e<d){d=e;b=f} } }); return d<0.15?b:null; }
  function cadre(p,ar){ var X=p.map(function(q){return q.x}),Y=p.map(function(q){return q.y}),x0=Math.min.apply(null,X),x1=Math.max.apply(null,X),y0=Math.min.apply(null,Y),y1=Math.max.apply(null,Y),h=(y1-y0)*1.22,w=h*0.8; if(w<(x1-x0)*1.15){w=(x1-x0)*1.15;h=w/0.8} var cx=(x0+x1)/2,cy=(y0+y1)/2; return {x:cx-w/2,y:cy-h/2,w:w,h:h}; }
  function photo(v,f,ar){ var z=cadre(f.p,ar), c=document.createElement('canvas'); c.width=448; c.height=560; var x=c.getContext('2d'), H=v.videoHeight, k=c.height/(z.h*H); x.fillStyle='#12382a'; x.fillRect(0,0,c.width,c.height); x.drawImage(v,-z.x*H*k,-z.y*H*k,v.videoWidth*k,H*k); squelette(x,f.p,H*k,z.x*H*k,z.y*H*k,4); return c.toDataURL('image/jpeg',0.82); }

  // ---------- Style ----------
  function style(){ if(document.getElementById('flCss')) return; var s=document.createElement('style'); s.id='flCss'; s.textContent=
   '#flW{position:fixed;inset:0;z-index:9000;background:var(--paper,#F3F5F0);color:var(--ink,#1C2620);overflow-y:auto;-webkit-overflow-scrolling:touch;font-family:Inter,sans-serif;font-size:16px;line-height:1.45;--ok:#237A4B;--mi:#A86A00;--ko:#B5431F;--ln:rgba(31,64,48,.14)}'
  +'#flW *{box-sizing:border-box}#flW h1,#flW h2,#flW h3{font-family:"Bricolage Grotesque",Inter,sans-serif;margin:0;line-height:1.15;letter-spacing:-.01em;color:inherit}#flW p{margin:0}#flW [hidden]{display:none!important}'
  +'.fl-top{position:sticky;top:0;z-index:5;background:#153225;color:#fff;padding:calc(env(safe-area-inset-top,0px) + 8px) 12px 8px;display:flex;align-items:center;gap:6px}.fl-top h1{font-size:1.15rem;flex:1;min-width:0}.fl-ib{width:44px;height:44px;border:0;background:none;color:inherit;display:flex;align-items:center;justify-content:center;border-radius:50%;cursor:pointer;flex:none}'
  +'.fl-c{max-width:820px;margin:0 auto;padding:20px 16px calc(40px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:24px}'
  +'.fl-b{min-height:50px;padding:0 12px;border-radius:14px;border:0;background:#1F6B45;color:#fff;font:700 1rem Inter,sans-serif;display:flex;align-items:center;justify-content:center;gap:10px;cursor:pointer;text-decoration:none}.fl-b.s{background:var(--card,#fff);color:inherit;border:1.5px solid var(--ln)}.fl-b:disabled{opacity:.5}.fl-b:focus-visible,.fl-ib:focus-visible,#flW button:focus-visible{outline:3px solid #7FB800;outline-offset:2px}.fl-r{display:flex;gap:10px;flex-wrap:wrap}.fl-r>.fl-b{flex:1 1 150px}'
  +'.fl-m{color:var(--stone,#65685F);font-size:.9rem}.fl-h2{font-size:1.15rem;font-weight:700;margin-bottom:10px!important}'
  +'.fl-li{display:flex;align-items:center;gap:14px;width:100%;padding:12px 4px;border:0;border-top:1px solid var(--ln);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}.fl-li b{display:block}.fl-li .fl-nt{width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:800 1.05rem "Bricolage Grotesque",Inter,sans-serif;color:#fff;flex:none}.fl-li>span:nth-child(2){flex:1;min-width:0}'
  +'.bg-ok{background:#237A4B}.bg-mi{background:#A86A00}.bg-ko{background:#B5431F}.c-ok{color:var(--ok)}.c-mi{color:var(--mi)}.c-ko{color:var(--ko)}'
  +'.fl-f{display:grid;grid-template-columns:1fr 1fr;gap:14px}.fl-f label{font-weight:600;font-size:.9rem;display:flex;flex-direction:column;gap:6px}.fl-f .t{grid-column:1/-1}.fl-f input,#flW textarea{width:100%;min-height:48px;padding:10px 14px;border-radius:12px;border:1.5px solid var(--ln);background:var(--card,#fff);color:inherit;font:400 16px Inter,sans-serif}'
  +'.fl-sg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;border:1.5px solid var(--ln);border-radius:12px;padding:3px;background:var(--card,#fff)}.fl-sg button{min-height:42px;border:0;border-radius:9px;background:none;color:inherit;font:600 .92rem Inter,sans-serif;cursor:pointer}.fl-sg .on{background:#1F6B45;color:#fff}'
  +'.fl-v{width:100%;max-height:52vh;background:#0c1712;border-radius:14px;display:block;object-fit:contain}.fl-rg{width:100%;height:36px;accent-color:#1F6B45}'
  +'.fl-pb{height:8px;border-radius:4px;background:var(--ln);overflow:hidden}.fl-pb i{display:block;height:100%;width:0;background:#7FB800;transition:width .2s}'
  +'.fl-sc{display:flex;align-items:center;gap:18px}.fl-sc .n{font:800 3.6rem/1 "Bricolage Grotesque",Inter,sans-serif;font-variant-numeric:tabular-nums}.fl-sc .n small{font-size:1.1rem;font-weight:600;opacity:.65}'
  +'.fl-ph{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.fl-ph.d{grid-template-columns:repeat(2,1fr);max-width:440px}.fl-ph figure{margin:0}.fl-ph img{width:100%;border-radius:10px;display:block;aspect-ratio:4/5;object-fit:cover}.fl-ph figcaption{font-size:.84rem;font-weight:600;margin-top:5px}@media(max-width:560px){.fl-ph{grid-template-columns:repeat(2,1fr)}}'
  +'.fl-pt{padding:12px 0;border-top:1px solid var(--ln)}.fl-pt b{display:flex;justify-content:space-between;gap:10px}'
  +'.fl-se h3{font-size:1.05rem;display:flex;justify-content:space-between;align-items:baseline;padding-bottom:6px;border-bottom:2px solid currentColor}.fl-me{padding:12px 0;border-bottom:1px solid var(--ln)}.fl-me .l{display:flex;justify-content:space-between;gap:12px;align-items:baseline;font-weight:600}.fl-me .l span:last-child{white-space:nowrap;font-weight:800;font-variant-numeric:tabular-nums}.fl-me .l small{font-weight:500;opacity:.7}'
  +'.fl-j{position:relative;height:8px;border-radius:4px;background:var(--ln);margin:9px 0 7px}.fl-j i{position:absolute;top:0;bottom:0;border-radius:4px;background:#7DBE8F}.fl-j u{position:absolute;top:-4px;width:6px;height:16px;margin-left:-3px;border-radius:3px;background:var(--ink,#1C2620);box-shadow:0 0 0 2px var(--paper,#fff)}.fl-me p{font-size:.88rem;color:var(--stone,#65685F)}.fl-me p b{font-weight:700}'
  +'.fl-av{padding:12px 14px;border-radius:12px;background:#FFF1D6;color:#4A3200;font-size:.92rem}.fl-av p+p{margin-top:6px!important}'
  +'.fl-ul{margin:0;padding:0;list-style:none}.fl-ul li{padding:10px 0;border-top:1px solid var(--ln)}.fl-ul li:first-child{border-top:0}'
  +'.fl-t{width:100%;border-collapse:collapse;font-size:.92rem}.fl-t th,.fl-t td{padding:9px 6px;text-align:right;border-bottom:1px solid var(--ln);font-variant-numeric:tabular-nums}.fl-t th:first-child,.fl-t td:first-child{text-align:left}'
  +'.fl-vid{position:relative;touch-action:manipulation}.fl-vid canvas{width:100%;border-radius:14px;display:block;background:#0c1712}.fl-ct{display:flex;align-items:center;gap:6px;margin-top:8px}.fl-ct input{flex:1}'
  +'@media(prefers-color-scheme:dark){:root:not([data-theme="light"]) #flW{--ok:#7FD09B;--mi:#F0B95A;--ko:#F29A78;--ln:rgba(255,255,255,.16)}}:root[data-theme="dark"] #flW{--ok:#7FD09B;--mi:#F0B95A;--ko:#F29A78;--ln:rgba(255,255,255,.16)}';
   document.head.appendChild(s); }

  function cadreEcran(titre,corps,ret){
    W.innerHTML='<div class="fl-top"><button type="button" class="fl-ib" data-a="'+(ret?'ret':'x')+'" aria-label="'+(ret?'Retour':'Fermer')+'">'+I(ret?IC.ret:IC.x)+'</button><h1>'+E(titre)+'</h1></div><div class="fl-c">'+corps+'</div>';
    W.scrollTop=0; var b=$('[data-a="ret"]'); if(b) b.onclick=ret; b=$('[data-a="x"]'); if(b) b.onclick=ferme;
  }
  function jour(t){ return new Date(t).toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'}); }
  function toast(m){ if(window.ecToast) window.ecToast(m); else alert(m); }

  // ---------- Accueil ----------
  function accueil(){
    libere();
    liste().then(function(l){
      var gr={}, or=[]; l.forEach(function(a){ var k=a.nom||'Sans nom'; if(!gr[k]){gr[k]=[];or.push(k)} gr[k].push(a); });
      cadreEcran('Analyse de foulée',
        '<button type="button" class="fl-b" id="flNew">'+I(IC.cam)+'Nouvelle analyse</button>'
       +'<section><h2 class="fl-h2">Bien filmer</h2><ul class="fl-ul"><li><b>De profil</b> : téléphone à hauteur de bassin, bien perpendiculaire, coureur entier de la tête aux pieds.</li><li><b>De dos</b> : dans l’axe, même hauteur. Pour le bassin, les genoux et l’alignement.</li><li><b>8 à 10 secondes</b> à allure stable, sur tapis ou en suivant le coureur. En 60 images par seconde, ou au ralenti pour des temps d’appui plus précis.</li><li>Une seule personne dans l’image, bonne lumière, vêtements près du corps.</li></ul></section>'
       +'<section><h2 class="fl-h2">Mes analyses</h2>'+(or.length?or.map(function(k){ return '<h3 style="font-size:1rem;margin:14px 0 6px">'+E(k)+'</h3>'+gr[k].map(function(a){ var b=bilan(a.r), n=b.note; return '<button type="button" class="fl-li" data-id="'+a.id+'"><span class="fl-nt bg-'+niv(n)[0]+'">'+n+'</span><span><b>'+jour(a.id)+'</b><span class="fl-m">'+(a.r.vue==='dos'?'De dos':'De profil')+(a.r.M.cadence?' · '+fr(a.r.M.cadence.v)+' pas/min':'')+'</span></span>'+I('<path d="M9 5l7 7-7 7"/>',18)+'</button>'; }).join(''); }).join('')
         :'<p class="fl-m">Aucune analyse pour l’instant. Elles seront gardées ici, sur cet appareil.</p>')+'</section>'
       +'<p class="fl-m">Les vidéos sont analysées sur ton appareil et ne sont jamais envoyées. Les mesures sont des repères de coaching, pas un diagnostic.</p>');
      $('#flNew').onclick=function(){ nouvelle(); };
      W.querySelectorAll('[data-id]').forEach(function(b){ b.onclick=function(){ SES=null; lire(+b.getAttribute('data-id')).then(rapport); }; });
    });
  }

  // ---------- Nouvelle analyse ----------
  var FORM={vue:'profil',ral:0};
  function nouvelle(){
    libere(); var cl=[]; try{ cl=(window.ecClients&&window.ecClients.list()||[]).map(function(c){return String(c.nom||'').split(/\s+/)[0]}); }catch(e){}
    cadreEcran('Nouvelle analyse',
      '<div class="fl-f"><label class="t">Coureur (prénom)<input id="flNom" list="flNoms" autocomplete="off" value="'+E(FORM.nom||'')+'"></label><datalist id="flNoms">'+cl.map(function(n){return '<option value="'+E(n)+'">'}).join('')+'</datalist>'
     +'<label>Taille (cm)<input id="flTaille" type="number" inputmode="numeric" min="90" max="220" value="'+(FORM.taille||'')+'"></label><label>Vitesse (km/h), si connue<input id="flVit" type="text" inputmode="decimal" value="'+E(FORM.vitT||'')+'"></label></div>'
     +'<div><p style="font-weight:600;font-size:.9rem;margin-bottom:6px">Vue</p><div class="fl-sg" data-k="vue"><button type="button" data-v="profil">De profil</button><button type="button" data-v="dos">De dos</button></div></div>'
     +'<div id="flChoix" class="fl-r"><label class="fl-b">'+I(IC.cam)+'Filmer<input type="file" accept="video/*" capture="environment" id="flCam" style="position:absolute;opacity:0;width:1px;height:1px"></label><label class="fl-b s">'+I(IC.gal)+'Galerie<input type="file" accept="video/*" id="flGal" style="position:absolute;opacity:0;width:1px;height:1px"></label></div>'
     +'<div id="flVue" hidden style="display:flex;flex-direction:column;gap:14px"><video id="flVid" class="fl-v" playsinline muted preload="auto"></video><canvas id="flApercu" class="fl-v" hidden></canvas>'
     +'<div id="flRegl"><label style="font-weight:600;font-size:.9rem" for="flDeb">Passage analysé : <span id="flPas"></span></label><input type="range" class="fl-rg" id="flDeb" min="0" max="0" step="0.1" value="0"><p class="fl-m">Place le début là où le coureur est entier dans l’image et à allure stable.</p>'
     +'<p style="font-weight:600;font-size:.9rem;margin:14px 0 6px">Vitesse de la vidéo</p><div class="fl-sg" data-k="ral"><button type="button" data-v="0">Auto</button><button type="button" data-v="1">Normale</button><button type="button" data-v="4">Ralenti ×4</button><button type="button" data-v="8">Ralenti ×8</button></div></div>'
     +'<div id="flProg" hidden><p id="flEtat" style="font-weight:600;margin-bottom:8px" aria-live="polite"></p><div class="fl-pb"><i></i></div><p class="fl-m" style="margin-top:8px">Garde l’appli ouverte pendant l’analyse.</p></div>'
     +'<button type="button" class="fl-b" id="flGo">Lancer l’analyse</button></div><div id="flErr" class="fl-av" role="alert" hidden></div>',accueil);
    W.querySelectorAll('.fl-sg').forEach(function(g){ var k=g.getAttribute('data-k'); function m(){ g.querySelectorAll('button').forEach(function(b){ var on=String(FORM[k])===b.getAttribute('data-v'); b.classList.toggle('on',on); b.setAttribute('aria-pressed',on); }); } g.onclick=function(e){ var b=e.target.closest('button'); if(b){ var v=b.getAttribute('data-v'); FORM[k]=k==='ral'?+v:v; m(); if(k==='ral'&&SES&&SES.regle) SES.regle(); } }; m(); });
    ['#flCam','#flGal'].forEach(function(i){ $(i).onchange=function(e){ var f=e.target.files&&e.target.files[0]; if(f) video(f); }; });
    $('#flGo').onclick=lance;
  }
  var DUR=14;   // secondes de vidéo analysées au maximum
  function video(f){
    var v=$('#flVid'); if(SES&&SES.url) URL.revokeObjectURL(SES.url); SES={url:URL.createObjectURL(f)}; $('#flErr').hidden=true;
    v.onerror=function(){ erreur('Cette vidéo ne s’ouvre pas sur cet appareil. Essaie une vidéo de l’appareil photo (MP4 ou MOV).'); };
    v.onloadedmetadata=function(){
      if(!v.videoWidth) return; $('#flVue').hidden=false; var d=v.duration, max, r=$('#flDeb'); function borne(){ max=Math.min(d,FORM.ral>1?DUR*2:DUR); SES.len=max; r.max=Math.max(0,d-max).toFixed(1); r.disabled=d<=max+0.05; } borne(); SES.regle=function(){ borne(); m(); };
      function m(){ var a=+r.value; $('#flPas').textContent='de '+fr(a,1)+' à '+fr(Math.min(d,a+max),1)+' s'; } r.oninput=function(){ m(); v.currentTime=+r.value+0.01; }; r.value=Math.max(0,(d-max)/2).toFixed(1); m(); v.currentTime=+r.value+0.01;
      $('#flVue').scrollIntoView({block:'start',behavior:'smooth'});
    };
    v.src=SES.url; v.load();
  }
  function erreur(t){ var e=$('#flErr'); if(e){ e.hidden=false; e.textContent=t; e.scrollIntoView({block:'center'}); } }
  var ERR={corps:'Je ne vois pas assez bien le coureur. Filme-le en entier, seul dans l’image, avec assez de lumière, ou déplace le passage analysé.',cycle:'Je ne retrouve pas un cycle de course régulier. Choisis un passage à allure stable d’au moins 3 secondes (plus long au ralenti).',appuis:'Je ne vois pas assez d’appuis. Les deux pieds doivent rester dans l’image sur au moins 3 foulées.'};
  function lance(){
    var v=$('#flVid'), a=+$('#flDeb').value, b=Math.min(v.duration,a+SES.len); stop=false;
    FORM.nom=$('#flNom').value.trim(); FORM.taille=+$('#flTaille').value||null; FORM.vitT=$('#flVit').value.trim(); var vit=parseFloat(FORM.vitT.replace(',','.'));
    if(FORM.taille&&(FORM.taille<90||FORM.taille>220)) return erreur('Vérifie la taille : elle doit être en centimètres, par exemple 175.');
    if(!(vit>=3&&vit<=30)) vit=null;
    $('#flErr').hidden=true; $('#flGo').hidden=true; $('#flRegl').hidden=true; $('#flChoix').hidden=true; $('#flProg').hidden=false; $('#flApercu').hidden=false;
    v.style.cssText='position:absolute;width:2px;height:2px;opacity:.01;pointer-events:none';   // la vidéo doit rester dans la page pour être lue
    function etat(t,q){ var e=$('#flEtat'); if(e){ e.textContent=t+' · '+Math.round(q*100)+' %'; $('.fl-pb i').style.width=(q*100)+'%'; } }
    function remet(){ v.style.cssText=''; $('#flGo').hidden=false; $('#flRegl').hidden=false; $('#flChoix').hidden=false; $('#flProg').hidden=true; $('#flApercu').hidden=true; }
    etat('Préparation',0); var wl=null; try{ if(navigator.wakeLock) navigator.wakeLock.request('screen').then(function(x){wl=x},function(){}); }catch(e){}
    // Le geste de l'utilisateur autorise la lecture (iPhone)
    v.muted=true; var p0=v.play(); if(p0&&p0.then) p0.then(function(){v.pause()},function(){});
    return charge(etat).then(function(lm){ v.pause(); return lecture(v,lm,a,b,etat); }).then(function(F){
      var o={vue:FORM.vue,taille:FORM.taille,vitesse:vit,ralenti:FORM.ral}, r=M.analyse(F,o), chg=null;
      if(r.err==='vue'){ chg=r.vueVue; o.vue=r.vueVue; r=M.analyse(F,o); }
      if(r.err){ remet(); erreur(ERR[r.err]||'L’analyse n’a pas abouti.'); return; }
      if(chg) r.av.unshift('La vidéo ressemble à une vue '+(chg==='dos'?'de dos':'de profil')+' : je l’ai analysée comme telle.');
      if(r.ralentiAuto) r.av.unshift('Vidéo au ralenti détectée (×'+r.ralenti+') : les temps sont corrigés.');
      var F2=r.brut; delete r.brut; var im=[], ar=v.videoWidth/v.videoHeight;
      return r.cles.reduce(function(s,c){ return s.then(function(){ var f=trouve(F2,c[2]); if(!f) return; return vaA(v,f.t+0.002).then(function(){ return dort(60); }).then(function(){ im.push({k:c[0],n:c[1],s:photo(v,f,ar)}); }); }); },Promise.resolve()).then(function(){
        var A={id:Date.now(),nom:FORM.nom,taille:FORM.taille,vit:vit,r:r,im:im,note:''}; SES.F=F2; SES.id=A.id; SES.ar=ar; SES.a=F2[0].t; SES.b=F2[F2.length-1].t;
        return garder(A).catch(function(){ toast('Analyse non enregistrée : mémoire de l’appareil pleine.'); }).then(function(){ rapport(A); });
      });
    }).catch(function(e){ if(e&&e.message==='stop') return; console.error(e); if(!$('#flGo')) return; remet(); erreur(/fichier|fetch|load/i.test(String(e&&e.message))?'Le module d’analyse ne s’est pas téléchargé en entier. Vérifie la connexion puis relance.':'L’analyse s’est arrêtée. Relance-la, ou essaie un passage plus court.'); }).then(function(){ try{ wl&&wl.release(); }catch(e){} });
  }

  // ---------- Rapport ----------
  function val(x){ return x.k==='pied'?pied(x.m.v)+' <small>'+fr(x.m.v)+'°</small>':fr(x.m.v,x.d.d)+' <small>'+x.d.u+'</small>'; }
  function gd(x,r){ var m=x.m; if(m.g===undefined||m.d===undefined) return ''; if(r.vue==='profil'&&x.k!=='contact') return ''; return ' <b>Gauche '+fr(m.g,x.d.d)+' · Droite '+fr(m.d,x.d.d)+'</b>'; }
  function phrase(b){ return b.note>=85?'Foulée solide, à entretenir.':b.note>=70?'Bonne base, avec '+(b.pts.length>1?b.pts.length+' points':'un point')+' à travailler.':'Des points nets à travailler en priorité.'; }
  function texte(x){ var d=x.d; if(x.k==='pied') return x.m.v>8?'Attaque talon. Ce n’est pas un défaut en soi : regarde surtout le tibia et la distance au bassin.':x.m.v<-1.6?'Attaque avant-pied : pense à renforcer et étirer les mollets.':'Pose à plat.'; if(x.k==='vol') return 'Temps où les deux pieds sont en l’air.'; if(x.k==='pas') return 'Distance entre deux appuis.'; return x.n===null||x.n>=85?d.ok:x.haut?(d.haut||d.ok):(d.bas||d.ok); }
  function jauge(x){ var d=x.d,j=d.j,q=function(v){return Math.max(0,Math.min(100,(v-j[0])/(j[1]-j[0])*100))}; if(!d.bon) return ''; return '<div class="fl-j" role="img" aria-label="Repère : '+fr(Math.max(j[0],d.bon[0]))+' à '+fr(d.bon[1])+' '+d.u+'"><i style="left:'+q(d.bon[0])+'%;right:'+(100-q(d.bon[1]))+'%"></i><u style="left:'+q(x.m.v)+'%"></u></div>'; }
  function rapport(A){
    var r=A.r, b=bilan(r), nv=niv(b.note), direct=SES&&SES.id===A.id&&SES.F;
    var sec=Object.keys(SEC).map(function(s){ var L=b.L.filter(function(x){return x.d.s===s}); if(!L.length) return ''; var c=niv(b.S[s]===undefined?null:b.S[s])[0];
      return '<section class="fl-se"><h3><span>'+SEC[s]+'</span>'+(b.S[s]!==undefined?'<span class="c-'+c+'">'+b.S[s]+'/100</span>':'')+'</h3>'+L.map(function(x){ var z=niv(x.n); return '<div class="fl-me"><div class="l"><span>'+x.d.n+'</span><span>'+val(x)+'</span></div>'+jauge(x)+'<p>'+(z[1]?'<b class="c-'+z[0]+'">'+z[1]+'.</b> ':'')+E(texte(x))+gd(x,r)+'</p></div>'; }).join('')+'</section>'; }).join('');
    cadreEcran(A.nom||'Analyse',
      '<section class="fl-sc"><div class="n c-'+nv[0]+'">'+b.note+'<small>/100</small></div><div><h2 style="font-size:1.2rem">'+phrase(b)+'</h2><p class="fl-m" style="margin-top:4px">'+jour(A.id)+' · '+(r.vue==='dos'?'de dos':'de profil')+(r.vit?' · '+fr(r.vit,1)+' km/h'+(A.vit?'':' (estimé)'):'')+' · fiabilité '+r.fiab+'</p></div></section>'
     +(r.av.length?'<div class="fl-av">'+r.av.map(function(t){return '<p>'+E(t)+'</p>'}).join('')+'</div>':'')
     +'<div class="fl-r"><button type="button" class="fl-b" id="flPdf">'+I(IC.pdf)+'PDF</button><button type="button" class="fl-b s" id="flCmp">'+I(IC.cmp)+'Comparer</button></div>'
     +(A.im.length?'<section><h2 class="fl-h2">Positions clés</h2><div class="fl-ph'+(r.vue==='dos'?' d':'')+'">'+A.im.map(function(i){return '<figure><img alt="'+E(i.n)+'" src="'+i.s+'"><figcaption>'+E(i.n)+'</figcaption></figure>'}).join('')+'</div><p class="fl-m" style="margin-top:8px">Vert : côté gauche. Orange : côté droit.</p></section>':'')
     +(b.pts.length?'<section><h2 class="fl-h2">À travailler en priorité</h2>'+b.pts.map(function(x){var z=niv(x.n);return '<div class="fl-pt"><b><span>'+x.d.n+'</span><span class="c-'+z[0]+'">'+val(x)+'</span></b><p class="fl-m">'+E(texte(x))+'</p></div>'}).join('')+'</section>':'')
     +(b.gm.length?'<section><h2 class="fl-h2">Gammes et exercices conseillés</h2><ul class="fl-ul">'+b.gm.map(function(g){return '<li>'+E(g)+'</li>'}).join('')+'</ul>'+(b.ex.length?'<p style="margin:12px 0!important"><b>Renfo :</b> '+b.ex.map(function(i){return E(EXO[i])}).join(', ')+'.</p><button type="button" class="fl-b s" id="flSea">Créer la séance de renfo</button>':'')+'</section>':'')
     +(direct?'<section><h2 class="fl-h2">Revoir image par image</h2><div class="fl-vid"><canvas id="flCv"></canvas></div><div class="fl-ct"><button type="button" class="fl-ib" id="flPl" aria-label="Lire au ralenti">'+I(IC.play)+'</button><button type="button" class="fl-ib" id="flM1" aria-label="Image précédente">'+I(IC.ret)+'</button><input type="range" class="fl-rg" id="flT" aria-label="Position dans la vidéo" min="0" max="'+(SES.F.length-1)+'" step="1" value="0"><button type="button" class="fl-ib" id="flP1" aria-label="Image suivante">'+I('<path d="M9 5l7 7-7 7"/>')+'</button></div><button type="button" class="fl-b s" id="flAng" style="width:100%">Mesurer un angle</button><p class="fl-m" id="flAngT" style="margin-top:8px" aria-live="polite">La vidéo n’est pas gardée : cette relecture disparaît quand tu quittes le rapport.</p></section>':'')
     +sec
     +'<section><label for="flNote" class="fl-h2" style="display:block">Mes notes de coach</label><textarea id="flNote" rows="4" placeholder="Elles apparaissent dans le PDF.">'+E(A.note)+'</textarea></section>'
     +'<p class="fl-m">Mesures en 2D à partir d’une vidéo : compte environ 5 à 8° d’écart possible sur les angles. Compare surtout des vidéos filmées dans les mêmes conditions.</p>'
     +'<button type="button" class="fl-b s c-ko" id="flDel">'+I(IC.del)+'Supprimer cette analyse</button>',accueil);
    $('#flNote').onchange=function(){ A.note=this.value; garder(A).catch(function(){}); };
    $('#flPdf').onclick=function(){ var x=this; x.disabled=true; A.note=$('#flNote').value; pdf(A,b).catch(function(e){ console.error(e); toast('Le PDF n’a pas pu être créé.'); }).then(function(){x.disabled=false}); };
    $('#flCmp').onclick=function(){ comparer(A); };
    var del=0; $('#flDel').onclick=function(){ if(!del){ del=1; this.lastChild.textContent='Toucher encore pour supprimer'; return; } tx('readwrite',function(s){return s.delete(A.id)}).then(accueil); };
    if($('#flSea')) $('#flSea').onclick=function(){ seance(b); };
    if(direct) relecture();
  }
  // Séance envoyée dans la boîte « Depuis Claude » de l'espace coach (même format que les codes EC1)
  function seance(b){
    var p={v:1,_k:'s',t:'Renfo foulée',l:'intermediaire',th:'stabilite',r:3,d:25,e:['poids_du_corps'],z:'bas_g',nf:0,w:[],c:[],m:b.ex,k:[],by:'Benoît'};
    var s=btoa(unescape(encodeURIComponent(JSON.stringify({v:1,items:[p]})))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    if(!window.ecImport) return toast('Création de séance indisponible ici.'); ferme(); window.ecImport('EC1.'+s);
  }
  // ---------- Relecture ----------
  var lec=null;
  function relecture(){
    var v=document.createElement('video'); v.muted=true; v.playsInline=true; v.setAttribute('playsinline',''); v.preload='auto'; v.style.cssText='position:absolute;width:2px;height:2px;opacity:.01;pointer-events:none'; $('.fl-vid').appendChild(v); v.src=SES.url;
    var c=$('#flCv'), x=c.getContext('2d'), F=SES.F, i=0, joue=false, occ=false, pts=null, k=null; lec=v;
    var hc=F.filter(function(f){return f.p}).map(function(f){return cadre(f.p,SES.ar).h}).sort(function(a,b){return a-b}), zh=Math.min(1.15,hc[Math.floor(hc.length*0.9)]*1.05), zw=zh*0.9; c.width=864; c.height=960; c.style.maxHeight='72vh'; c.style.width='auto'; c.style.maxWidth='100%'; c.style.margin='0 auto';   // l'image suit le coureur
    function dess(){ var p=F[i].p, K=c.height/zh, cx=p?(p[23].x+p[24].x)/2:SES.ar/2, cy=p?(p[11].y+p[12].y+p[23].y*2+p[24].y*2+p[27].y*0)/6+zh*0.06:0.5, ox=(cx-zw/2)*K, oy=(cy-zh/2)*K; x.fillStyle='#0c1712'; x.fillRect(0,0,c.width,c.height); x.drawImage(v,-ox,-oy,SES.ar*K,K); if(p&&!pts) squelette(x,p,K,ox,oy,4);
      if(pts){ x.lineWidth=5; x.strokeStyle='#B6E34A'; x.beginPath(); pts.forEach(function(p,n){ n?x.lineTo(p.x,p.y):x.moveTo(p.x,p.y); }); x.stroke(); pts.forEach(function(p){ x.beginPath(); x.arc(p.x,p.y,9,0,7); x.fillStyle='#fff'; x.fill(); x.stroke(); }); } }
    function va(n){ if(lec!==v) return; if(occ){ k=n; return; } i=Math.max(0,Math.min(F.length-1,n)); $('#flT').value=i; occ=true; vaA(v,F[i].t+0.002).then(function(){ occ=false; if(lec!==v) return; dess(); if(k!==null){ var z=k; k=null; va(z); } else if(joue){ if(i>=F.length-1) i=-1; setTimeout(function(){ if(joue&&lec===v) va(i+1); },40); } }); }
    v.onloadeddata=function(){ va(0); }; v.load();
    function pau(){ joue=false; $('#flPl').innerHTML=I(IC.play); }
    $('#flPl').onclick=function(){ if(joue) return pau(); pts=null; joue=true; this.innerHTML=I(IC.pause); va(i); };
    $('#flM1').onclick=function(){ pau(); pts=pts&&[]; va(i-1); }; $('#flP1').onclick=function(){ pau(); pts=pts&&[]; va(i+1); }; $('#flT').oninput=function(){ pau(); pts=pts&&[]; va(+this.value); };
    $('#flAng').onclick=function(){ pau(); pts=pts?null:[]; this.textContent=pts?'Terminer la mesure':'Mesurer un angle'; $('#flAngT').textContent=pts?'Touche 3 points sur l’image : le sommet de l’angle en deuxième.':''; dess(); };
    c.onclick=function(e){ if(!pts) return; var q=c.getBoundingClientRect(); if(pts.length===3) pts=[]; pts.push({x:(e.clientX-q.left)/q.width*c.width,y:(e.clientY-q.top)/q.height*c.height}); dess(); if(pts.length===3) $('#flAngT').textContent='Angle mesuré : '+fr(M.angle(pts[0],pts[1],pts[2]))+'°. Touche l’image pour recommencer.'; };
  }
  function libere(){ stop=true; lec=null; if(SES&&SES.url) URL.revokeObjectURL(SES.url); SES=null; }

  // ---------- Comparaison ----------
  function comparer(A){
    liste().then(function(l){
      var L=l.filter(function(x){return x.id!==A.id&&x.r.vue===A.r.vue}); L.sort(function(a,b){return (b.nom===A.nom)-(a.nom===A.nom)||b.id-a.id});
      cadreEcran('Comparer',(L.length?'<p>Comparer avec quelle analyse '+(A.r.vue==='dos'?'de dos':'de profil')+' ?</p><div>'+L.map(function(a){return '<button type="button" class="fl-li" data-id="'+a.id+'"><span class="fl-nt bg-'+niv(bilan(a.r).note)[0]+'">'+bilan(a.r).note+'</span><span><b>'+E(a.nom||'Sans nom')+'</b><span class="fl-m">'+jour(a.id)+'</span></span></button>'}).join('')+'</div>':'<p>Il faut une deuxième analyse '+(A.r.vue==='dos'?'de dos':'de profil')+' pour comparer.</p>'),function(){rapport(A)});
      W.querySelectorAll('[data-id]').forEach(function(b){ b.onclick=function(){ var B=L.filter(function(x){return x.id===+b.getAttribute('data-id')})[0]; duo(A.id>B.id?B:A,A.id>B.id?A:B,A); }; });
    });
  }
  function duo(a,b,ret){
    var x=bilan(a.r), y=bilan(b.r), D=reperes(b.r.vit);
    function tt(z){ return E((a.nom!==b.nom?(z.nom||'Sans nom')+' · ':''))+new Date(z.id).toLocaleDateString('fr-FR',{day:'numeric',month:'short'}); }
    var ks=Object.keys(D).filter(function(k){return a.r.M[k]&&b.r.M[k]});
    cadreEcran('Avant / après','<div style="overflow-x:auto"><table class="fl-t"><thead><tr><th>Mesure</th><th>'+tt(a)+'</th><th>'+tt(b)+'</th><th>Écart</th></tr></thead><tbody><tr><td><b>Note</b></td><td><b>'+x.note+'</b></td><td><b>'+y.note+'</b></td><td><b>'+(y.note>x.note?'+':'')+fr(y.note-x.note)+'</b></td></tr>'
      +ks.map(function(k){ var d=D[k], u=a.r.M[k].v, w=b.r.M[k].v, n0=note(reperes(a.r.vit)[k],u), n1=note(d,w), e=w-u, mg={cadence:3,contact:25,osc:1.5,avance:6,symetrie:6,ligne:15}[k]||10, c=n0===null||Math.abs(n1-n0)<5||Math.abs(e)<mg?'':n1>n0?'c-ok':'c-ko'; return '<tr><td>'+d.n+' <span class="fl-m">('+d.u+')</span></td><td>'+fr(u,d.d)+'</td><td>'+fr(w,d.d)+'</td><td class="'+c+'">'+(e>0?'+':'')+fr(e,d.d)+(c?(c==='c-ok'?' mieux':' moins bien'):'')+'</td></tr>'; }).join('')+'</tbody></table></div><p class="fl-m">« Mieux » ou « moins bien » n’apparaît que si l’écart dépasse la marge d’erreur de la mesure.</p>'
      +b.im.map(function(i){ var j=a.im.filter(function(z){return z.k===i.k})[0]; return j?'<section><h2 class="fl-h2">'+E(i.n)+'</h2><div class="fl-ph d" style="max-width:none"><figure><img alt="Avant" src="'+j.s+'"><figcaption>'+tt(a)+'</figcaption></figure><figure><img alt="Après" src="'+i.s+'"><figcaption>'+tt(b)+'</figcaption></figure></div></section>':''; }).join(''),function(){rapport(ret)});
  }

  // ---------- PDF (A4, dessiné ici, sans service extérieur) ----------
  function image(s){ return new Promise(function(ok){ if(!s) return ok(null); var i=new Image(); i.onload=function(){ok(i)}; i.onerror=function(){ok(null)}; i.src=s; }); }
  function pdf(A,b){
    var r=A.r, L=1240, H=1754, mg=90, pages=[], x=null, y=0, C={ok:'#237A4B',mi:'#A86A00',ko:'#B5431F','':'#1C2620'};
    var wm=(getComputedStyle(document.documentElement).getPropertyValue('--ec-wm').match(/url\(["']?(data:[^"')]+)/)||[])[1], lg=(document.querySelector('.site-logo')||{}).src;
    return Promise.all([image(lg),image(wm),document.fonts?document.fonts.ready:null].concat(A.im.map(function(i){return image(i.s)}))).then(function(G){
      var logo=G[0], fil=G[1], ph=G.slice(3);
      function f(t,g,d){ x.font=(g||400)+' '+t+'px '+(d?'"Bricolage Grotesque",':'')+'Inter,Helvetica,Arial,sans-serif'; }
      function page(){ var c=document.createElement('canvas'); c.width=L; c.height=H; x=c.getContext('2d'); x.fillStyle='#fff'; x.fillRect(0,0,L,H); pages.push(c); if(fil){ x.globalAlpha=0.1; var w=760, h=Math.round(w*fil.height/fil.width), q=document.createElement('canvas'), z=q.getContext('2d'); q.width=w; q.height=h; z.drawImage(fil,0,0,w,h); z.globalCompositeOperation='source-in'; z.fillStyle='#5E8F1E'; z.fillRect(0,0,w,h); x.drawImage(q,(L-w)/2,(H-h)/2); x.globalAlpha=1; } y=mg; x.textBaseline='alphabetic'; }
      function place(h){ if(y+h>H-110) page(); }
      function par(t,tx,lw,t0,li,coul,g,sec){ f(t0,g); x.fillStyle=coul||'#1C2620'; var m=String(t).split(/\s+/), l=''; m.forEach(function(q){ if(x.measureText(l+' '+q).width>lw&&l){ if(sec) place(li); f(t0,g); x.fillStyle=coul||'#1C2620'; x.fillText(l,tx,y); y+=li; l=q; } else l=l?l+' '+q:q; }); if(l){ x.fillText(l,tx,y); y+=li; } }
      function titre(t){ place(110); y+=22; f(32,700,1); x.fillStyle='#1F4030'; x.fillText(t,mg,y+14); y+=52; }
      page();
      if(logo){ var lh=92, lw=lh*logo.width/logo.height; x.drawImage(logo,L-mg-lw,mg-30,lw,lh); }
      f(46,800,1); x.fillStyle='#1F4030'; x.fillText('Analyse de foulée',mg,mg+22); f(26,600); x.fillStyle='#1C2620'; x.fillText((A.nom?A.nom+' · ':'')+jour(A.id),mg,mg+64); y=mg+120;
      var nv=niv(b.note); f(110,800,1); x.fillStyle=C[nv[0]]; x.fillText(String(b.note),mg,y+92); var nw=x.measureText(String(b.note)).width; f(30,600); x.fillText('/100',mg+nw+10,y+92);
      var yy=y; y+=42; par(phrase(b),mg+340,L-2*mg-340,30,38,'#1C2620',700); par((r.vue==='dos'?'Vue de dos':'Vue de profil')+(r.vit?' · '+fr(r.vit,1)+' km/h'+(A.vit?'':' (estimé)'):'')+' · fiabilité '+r.fiab,mg+340,L-2*mg-340,24,32,'#65685F'); y=yy+150;
      if(ph.length){ var n=ph.length, iw=n>2?(L-2*mg-3*18)/4:300, ih=iw*1.25; ph.forEach(function(i,k){ if(i) x.drawImage(i,mg+k*(iw+18),y,iw,ih); f(22,600); x.fillStyle='#1C2620'; x.fillText(A.im[k].n,mg+k*(iw+18),y+ih+30); }); y+=ih+50; }
      if(b.pts.length){ titre('À travailler en priorité'); b.pts.forEach(function(q){ place(90); f(26,700); x.fillStyle=C[niv(q.n)[0]]; x.fillText(q.d.n+' : '+(q.k==='pied'?pied(q.m.v):fr(q.m.v,q.d.d)+' '+q.d.u),mg,y); y+=34; par(texte(q),mg,L-2*mg,24,32,'#3E463F',400,1); y+=12; }); }
      if(b.gm.length){ titre('Gammes et renforcement'); b.gm.forEach(function(g){ place(70); par('– '+g,mg,L-2*mg,24,32,'#1C2620',400,1); y+=6; }); if(b.ex.length){ place(70); par('Renfo : '+b.ex.map(function(i){return EXO[i]}).join(', ')+'.',mg,L-2*mg,24,32,'#1C2620',600,1); } }
      if(A.note&&A.note.trim()){ titre('Le mot du coach'); A.note.trim().split('\n').forEach(function(t){ place(40); par(t||' ',mg,L-2*mg,25,35,'#1C2620',400,1); }); }
      Object.keys(SEC).forEach(function(s){ var M=b.L.filter(function(q){return q.d.s===s}); if(!M.length) return; place(200); titre(SEC[s]+(b.S[s]!==undefined?' · '+b.S[s]+'/100':''));
        M.forEach(function(q){ place(80); var z=niv(q.n), d=q.d, j=d.j; f(24,600); x.fillStyle='#1C2620'; x.textAlign='left'; x.fillText(d.n,mg,y); x.textAlign='right'; x.fillStyle=C[z[0]]; f(24,800); x.fillText(q.k==='pied'?pied(q.m.v)+' ('+fr(q.m.v)+'°)':fr(q.m.v,d.d)+' '+d.u,mg+670,y); x.textAlign='left';
          if(d.bon){ var gx=mg+710,gw=L-mg-gx,p=function(v){return gx+gw*Math.max(0,Math.min(1,(v-j[0])/(j[1]-j[0])))}; x.fillStyle='#E3E8E0'; x.fillRect(gx,y-14,gw,10); x.fillStyle='#7DBE8F'; x.fillRect(p(d.bon[0]),y-14,p(d.bon[1])-p(d.bon[0]),10); x.fillStyle='#1C2620'; x.fillRect(p(q.m.v)-4,y-20,8,22); }
          y+=30; par((z[1]?z[1]+'. ':'')+texte(q)+gd(q,r).replace(/<[^>]+>/g,''),mg,L-2*mg,21,27,'#65685F',400,1); y+=16; }); });
      pages.forEach(function(c,k){ x=c.getContext('2d'); f(19,400); x.fillStyle='#65685F'; x.textAlign='left'; x.fillText('Repères de coaching mesurés sur vidéo (écart possible : 5 à 8° sur les angles). Ne remplace pas un avis médical.',mg,H-62); x.textAlign='right'; x.fillText((k+1)+'/'+pages.length,L-mg,H-62); x.textAlign='left'; x.fillText('Ethik’Coach · www.ethikcoach.fr · 06 11 32 32 45',mg,H-34); });
      var nom='Analyse-foulee'+(A.nom?'-'+A.nom.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9]+/g,'-'):'')+'-'+new Date(A.id).toISOString().slice(0,10)+'.pdf';
      var bl=new Blob([enPdf(pages)],{type:'application/pdf'}), fi=null; try{ fi=new File([bl],nom,{type:'application/pdf'}); }catch(e){}
      window.ecFoulee._pdf=bl;
      if(fi&&navigator.canShare&&navigator.canShare({files:[fi]})) return navigator.share({files:[fi],title:'Analyse de foulée'}).catch(function(e){ if(e&&e.name!=='AbortError') telecharge(bl,nom); });
      telecharge(bl,nom);
    });
  }
  function telecharge(b,n){ var a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=n; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){URL.revokeObjectURL(a.href)},60000); }
  function enPdf(P){
    var bouts=[], pos=0, ref=[], enc=new TextEncoder(); function e(s){ var b=typeof s==='string'?enc.encode(s):s; bouts.push(b); pos+=b.length; } function o(n,s){ ref[n]=pos; e(n+' 0 obj\n'+s+'\nendobj\n'); }
    e('%PDF-1.4\n'); o(1,'<</Type/Catalog/Pages 2 0 R>>'); o(2,'<</Type/Pages/Count '+P.length+'/Kids['+P.map(function(_,i){return (3+i*3)+' 0 R'}).join(' ')+']>>');
    P.forEach(function(c,i){ var n=3+i*3, d=atob(c.toDataURL('image/jpeg',0.9).split(',')[1]), b=new Uint8Array(d.length); for(var k=0;k<d.length;k++) b[k]=d.charCodeAt(k); var t='q 595.28 0 0 841.89 0 0 cm /I Do Q';
      o(n,'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I '+(n+1)+' 0 R>>>>/Contents '+(n+2)+' 0 R>>');
      ref[n+1]=pos; e((n+1)+' 0 obj\n<</Type/XObject/Subtype/Image/Width '+c.width+'/Height '+c.height+'/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length '+b.length+'>>\nstream\n'); e(b); e('\nendstream\nendobj\n'); o(n+2,'<</Length '+t.length+'>>\nstream\n'+t+'\nendstream'); });
    var xr=pos, n=ref.length; e('xref\n0 '+n+'\n0000000000 65535 f \n'); for(var i=1;i<n;i++) e(('0000000000'+ref[i]).slice(-10)+' 00000 n \n'); e('trailer\n<</Size '+n+'/Root 1 0 R>>\nstartxref\n'+xr+'\n%%EOF'); return new Blob(bouts);
  }

  function ferme(){ libere(); if(W){ W.remove(); W=null; } document.documentElement.style.overflow=''; }
  function ouvre(){ style(); if(!W){ W=document.createElement('div'); W.id='flW'; W.setAttribute('role','dialog'); W.setAttribute('aria-modal','true'); W.setAttribute('aria-label','Analyse de foulée'); document.body.appendChild(W); document.documentElement.style.overflow='hidden'; } accueil(); }
  window.ecFoulee={open:ouvre,close:ferme,retour:function(){ var b=W&&(W.querySelector('[data-a="ret"]')||W.querySelector('[data-a="x"]')); if(b) b.click(); }};
})();

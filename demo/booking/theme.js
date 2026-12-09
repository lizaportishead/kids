/* ПРОТОТИП: цвета страницы записи по логотипу площадки.
   Чёрно-белый логотип — чёрно-белая тема; нет логотипа — цвета Клубка. */
(function(){
  "use strict";
  function hsl(r,g,b){
    r/=255; g/=255; b/=255;
    var max=Math.max(r,g,b), min=Math.min(r,g,b), l=(max+min)/2, d=max-min, h=0, s=0;
    if(d){
      s = d/(1-Math.abs(2*l-1));
      h = max===r ? ((g-b)/d+6)%6 : max===g ? (b-r)/d+2 : (r-g)/d+4;
      h *= 60;
    }
    return [h,s,l];
  }
  function lum(c){
    var f=function(v){ v/=255; return v<=.03928 ? v/12.92 : Math.pow((v+.055)/1.055,2.4); };
    return .2126*f(c[0]) + .7152*f(c[1]) + .0722*f(c[2]);
  }
  function mix(c, to, k){ return c.map(function(v,i){ return Math.round(v + (to[i]-v)*k); }); }
  function css(c){ return "rgb(" + c.join(",") + ")"; }
  var WHITE=[255,255,255], INK=[32,30,29];

  // темнее, но без «грязи»: уменьшаем светлоту, насыщенность сохраняем
  function darker(c, step){
    var q=hsl(c[0],c[1],c[2]), h=q[0], s=q[1], l=Math.max(0,q[2]-step);
    var a=s*Math.min(l,1-l);
    return [0,8,4].map(function(n){ var k=(n+h/30)%12; return Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1)))); });
  }

  // самый заметный насыщенный цвет логотипа; null — логотип чёрно-белый
  function pick(img){
    var c=document.createElement("canvas"), n=64; c.width=c.height=n;
    var x=c.getContext("2d"); x.drawImage(img,0,0,n,n);
    var px=x.getImageData(0,0,n,n).data, bins=[], seen=0, colored=0;
    for(var i=0;i<px.length;i+=4){
      if(px[i+3]<200) continue;
      seen++;
      var q=hsl(px[i],px[i+1],px[i+2]);
      if(q[1]<.35 || q[2]<.2 || q[2]>.85) continue;
      colored++;
      var k=Math.floor(q[0]/15), b=bins[k]||(bins[k]={w:0,r:0,g:0,b:0});
      b.w+=q[1]; b.r+=px[i]*q[1]; b.g+=px[i+1]*q[1]; b.b+=px[i+2]*q[1];
    }
    if(!seen || colored/seen<.06) return null;
    var best=bins.filter(Boolean).sort(function(a,b){ return b.w-a.w; })[0];
    return [best.r,best.g,best.b].map(function(v){ return Math.round(v/best.w); });
  }

  function apply(c){
    // белый текст на кнопке должен читаться; светлые цвета получают тёмный текст
    var light = lum(c) > .4;
    var btn = c.slice();
    while(!light && 1.05/(lum(btn)+.05) < 2.8) btn = darker(btn, .02);
    var text = c.slice();
    while(1.05/(lum(text)+.05) < 3.6) text = darker(text, .02);
    var v = {
      "--acc": css(btn), "--acc-hover": css(darker(btn,.08)), "--acc-ink": light ? css(INK) : "#fff",
      "--acc-text": css(text),
      "--sel": css(mix(c,WHITE,.72)),
      "--soft": css(mix(c,WHITE,.9)), "--chip": css(mix(c,WHITE,.88)), "--chip-ink": css(mix(text,INK,.45))
    };
    set(v);
  }
  function set(v){ Object.keys(v).forEach(function(k){ document.documentElement.style.setProperty(k, v[k]); }); }

  // чёрно-белый логотип — чёрно-белая страница
  var MONO = {
    "--acc": "#201e1d", "--acc-hover": "#000", "--acc-ink": "#fff", "--acc-text": "#201e1d",
    "--sel": "#dedcd8", "--soft": "#f3f2f0", "--chip": "#f1f0ee", "--chip-ink": "#35312c"
  };

  window.KlubokTheme = {
    fromLogo: function(src){
      var img=new Image();
      img.onload=function(){ try{ var c=pick(img); if(c) apply(c); else set(MONO); }catch(e){} };
      img.src=src;
    },
    pick: pick
  };
})();

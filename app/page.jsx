"use client";
import React, {useEffect, useMemo, useState} from "react";
import { Bar } from "react-chartjs-2";
import "chart.js/auto";
import jsPDF from "jspdf";

/** Clean redesign (v14)
 *  - Light, clinic-friendly theme
 *  - Larger title, centered domain name
 *  - Subtle buttons (not dark)
 *  - Progress donut on right
 *  - Summary with CATEGORY column and explanations
 *  - Thank-you + redirect
 *  - True local IRT CAT (GRM; min=4, max=8, stop SE≤0.40)
 */

const domains = [
  "Physical Function",
  "Pain Interference",
  "Fatigue",
  "Anxiety",
  "Depression",
  "Ability to Participate in Social Roles",
];

const responseOptions = ["Never","Rarely","Sometimes","Often","Always"];
const symptomDomains = new Set(["Fatigue","Pain Interference","Anxiety","Depression"]);
const functionDomains = new Set(["Physical Function","Ability to Participate in Social Roles"]);

// ---- IRT helpers (GRM) ----
function logistic(x){ return 1/(1+Math.exp(-x)); }
function grmCategoryProbs(theta,a,b){
  const F=[1.0];
  for(let k=0;k<b.length;k++) F.push(logistic(a*(theta-b[k])));
  F.push(0.0);
  const m=5, P=new Array(m).fill(0);
  for(let k=0;k<m;k++) P[k]=Math.max(F[k]-F[k+1],1e-12);
  return P;
}
function grmCategoryDerivs(theta,a,b){
  const F=[1.0], dF=[0.0];
  for(let k=0;k<b.length;k++){
    const z=a*(theta-b[k]); const fk=logistic(z); F.push(fk); dF.push(a*fk*(1-fk));
  }
  F.push(0.0); dF.push(0.0);
  const m=5, dP=new Array(m).fill(0);
  for(let k=0;k<m;k++) dP[k]=dF[k]-dF[k+1];
  return dP;
}
function itemInformation(theta,item){
  const P=grmCategoryProbs(theta,item.a,item.b);
  const dP=grmCategoryDerivs(theta,item.a,item.b);
  let info=0; for(let k=0;k<P.length;k++){ info+=(dP[k]*dP[k])/P[k]; }
  return info;
}
function prior(theta){ return 0.39894228*Math.exp(-0.5*theta*theta); }
function eapTheta(resps){
  const grid=[]; for(let t=-4;t<=4.0001;t+=0.1) grid.push(parseFloat(t.toFixed(1)));
  let logw = grid.map((th)=> {
    let logp=Math.log(prior(th)+1e-12);
    for(const r of resps){
      const P=grmCategoryProbs(th,r.a,r.b);
      logp+=Math.log(P[r.respIndex]+1e-12);
    }
    return logp;
  });
  const mx=Math.max(...logw); const w=logw.map(x=>Math.exp(x-mx));
  const Z=w.reduce((a,b)=>a+b,0); const norm=w.map(x=>x/Z);
  const mean=norm.reduce((acc,wi,i)=>acc+wi*grid[i],0);
  const variance=norm.reduce((acc,wi,i)=>acc+wi*(grid[i]-mean)**2,0);
  return { theta:mean, se:Math.sqrt(variance) };
}

function bankFor(domain){
  const mk=(prompt,a,b)=>({prompt,a,b});
  switch(domain){
    case "Physical Function":
      return [
        mk("Are you able to walk briskly outdoors?", 1.6, [-1.6,-0.8,0.2,1.2]),
        mk("Can you climb one flight of stairs without resting?", 1.8, [-1.4,-0.6,0.4,1.3]),
        mk("Can you carry a heavy grocery bag?", 1.4, [-1.2,-0.4,0.6,1.6]),
        mk("Can you stand for 30 minutes?", 1.1, [-1.0,-0.2,0.8,1.7]),
        mk("Can you bend to pick up a small object from the floor?", 1.2, [-1.3,-0.5,0.5,1.5]),
        mk("Are you able to get in and out of a car?", 1.0, [-1.8,-0.9,0.2,1.1]),
        mk("Are you able to reach overhead?", 0.9, [-1.5,-0.7,0.3,1.4]),
        mk("Can you lift 10 pounds to shoulder height?", 1.5, [-1.1,-0.3,0.7,1.7]),
      ];
    case "Pain Interference":
      return [
        mk("In the past 7 days, pain made it hard to do your usual activities.", 1.7, [-1.8,-0.8,0.2,1.2]),
        mk("Pain kept you from standing for long.", 1.5, [-1.6,-0.7,0.3,1.3]),
        mk("Pain interfered with enjoying social activities.", 1.6, [-1.4,-0.6,0.4,1.4]),
        mk("Pain made it hard to concentrate.", 1.3, [-1.2,-0.4,0.6,1.6]),
        mk("Pain disrupted your sleep.", 1.2, [-1.0,0.0,0.9,1.8]),
        mk("Pain affected your mood.", 1.0, [-1.3,-0.3,0.7,1.7]),
        mk("Because of pain, you limited time with others.", 1.4, [-1.5,-0.5,0.5,1.5]),
        mk("Pain made it hard to work around the home.", 1.8, [-1.7,-0.9,0.1,1.1]),
      ];
    case "Fatigue":
      return [
        mk("I felt unusually tired.", 1.5, [-1.8,-0.8,0.2,1.2]),
        mk("I had trouble starting things because I was tired.", 1.6, [-1.6,-0.7,0.3,1.3]),
        mk("I felt exhausted.", 1.8, [-1.4,-0.6,0.4,1.4]),
        mk("I felt tired even after resting.", 1.3, [-1.2,-0.4,0.6,1.6]),
        mk("I was too tired to enjoy things I like.", 1.2, [-1.0,0.0,0.9,1.8]),
        mk("I needed to nap during the day.", 1.0, [-1.3,-0.3,0.7,1.7]),
        mk("I felt physically drained.", 1.4, [-1.5,-0.5,0.5,1.5]),
        mk("I lacked energy.", 1.7, [-1.7,-0.9,0.1,1.1]),
      ];
    case "Anxiety":
      return [
        mk("I felt nervous.", 1.6, [-1.6,-0.7,0.3,1.3]),
        mk("I had difficulty relaxing.", 1.5, [-1.4,-0.6,0.4,1.4]),
        mk("I felt fearful.", 1.7, [-1.8,-0.8,0.2,1.2]),
        mk("I worried about many things.", 1.4, [-1.2,-0.4,0.6,1.6]),
        mk("I felt uneasy.", 1.1, [-1.0,0.0,0.9,1.8]),
        mk("I felt tense.", 1.2, [-1.3,-0.3,0.7,1.7]),
        mk("I had sudden feelings of panic.", 1.8, [-1.7,-0.9,0.1,1.1]),
        mk("I felt on edge.", 1.3, [-1.5,-0.5,0.5,1.5]),
      ];
    case "Depression":
      return [
        mk("I felt sad.", 1.7, [-1.7,-0.8,0.2,1.2]),
        mk("I had trouble enjoying things.", 1.6, [-1.6,-0.7,0.3,1.3]),
        mk("I felt hopeless.", 1.9, [-1.4,-0.5,0.5,1.4]),
        mk("I felt like a failure.", 1.5, [-1.2,-0.4,0.6,1.6]),
        mk("I felt worthless.", 1.4, [-1.0,0.0,0.9,1.8]),
        mk("I felt disappointed in myself.", 1.1, [-1.3,-0.3,0.7,1.7]),
        mk("I felt lonely.", 1.2, [-1.5,-0.5,0.5,1.5]),
        mk("I had little interest in doing things.", 1.8, [-1.7,-0.9,0.1,1.1]),
      ];
    case "Ability to Participate in Social Roles":
      return [
        mk("I was able to do my usual work.", 1.4, [-1.6,-0.7,0.3,1.4]),
        mk("I could participate in social activities.", 1.6, [-1.5,-0.6,0.4,1.5]),
        mk("I fulfilled my family responsibilities.", 1.3, [-1.3,-0.4,0.6,1.6]),
        mk("I maintained friendships.", 1.0, [-1.1,-0.3,0.7,1.7]),
        mk("I was satisfied with my social roles.", 1.2, [-1.4,-0.5,0.5,1.5]),
        mk("I could spend time with friends.", 1.1, [-1.2,-0.4,0.6,1.6]),
        mk("I could manage my responsibilities.", 1.5, [-1.7,-0.8,0.2,1.2]),
        mk("I kept up with daily activities.", 1.7, [-1.8,-0.9,0.1,1.1]),
      ];
    default: return [];
  }
}

function categoryFor(domain,t){
  if (symptomDomains.has(domain)){
    if (t < 45) return {label:"None–Mild", color:"bg-emerald-600"};
    if (t <= 55) return {label:"Average", color:"bg-sky-600"};
    if (t <= 65) return {label:"Moderate", color:"bg-amber-600"};
    return {label:"Severe", color:"bg-rose-600"};
  } else {
    if (t >= 60) return {label:"Above Average", color:"bg-emerald-600"};
    if (t >= 55) return {label:"Slightly Above", color:"bg-sky-600"};
    if (t >= 45) return {label:"Average", color:"bg-indigo-600"};
    if (t >= 35) return {label:"Mild Limitation", color:"bg-amber-600"};
    return {label:"Moderate–Severe Limitation", color:"bg-rose-600"};
  }
}
function interpret(domain,t){
  const base="PROMIS-style T-score (mean 50, SD 10).";
  const dir=symptomDomains.has(domain)?"Higher scores indicate MORE of the symptom/problem.":"Higher scores indicate BETTER function/ability.";
  let band=t<40?"Well below average (≤1 SD)":t<45?"Slightly below average":t<=55?"Average range":t<=60?"Slightly above average":"Well above average (≥1 SD)";
  let meaning;
  if (symptomDomains.has(domain)) meaning=t<45?"fewer/less severe symptoms than most people":t<=55?"symptom levels similar to most people":"more/more severe symptoms than most people";
  else meaning=t<45?"lower function/participation than most people":t<=55?"function/participation similar to most people":"better function/greater participation than most people";
  return `${band}. ${base} ${dir} For ${domain.toLowerCase()}, this suggests ${meaning}.`;
}

function Button({children, className="", ...props}){
  return <button className={`btn btn-primary ${className}`} {...props}>{children}</button>;
}

export default function App(){
  const [domainIndex,setDomainIndex]=useState(0);
  const domain=domains[domainIndex];
  const bank=useMemo(()=>bankFor(domain),[domain]);

  const [admin,setAdmin]=useState([]);
  const [resps,setResps]=useState([]);   // [{idx, respIndex}]
  const [theta,setTheta]=useState(0);
  const [se,setSe]=useState(1);
  const [currentIdx,setCurrentIdx]=useState(null);
  const [finals,setFinals]=useState([]);
  const [summary,setSummary]=useState(false);

  const minItems=4, maxItems=8, targetSE=0.40;

  useEffect(()=>{
    setAdmin([]); setResps([]); setTheta(0); setSe(1);
    // pick most informative at theta 0
    let best=-1,bestI=-1; for(let i=0;i<bank.length;i++){ const inf=itemInformation(0,bank[i]); if(inf>bestI){bestI=inf; best=i;} }
    setCurrentIdx(best);
  },[bank]);

  function eap(responses){
    return eapTheta(responses.map(r=>({a:bank[r.idx].a,b:bank[r.idx].b,respIndex:r.respIndex})));
  }
  function nextIndex(th){
    let best=-1, bestI=-1;
    for(let i=0;i<bank.length;i++){
      if(admin.includes(i)) continue;
      const inf=itemInformation(th,bank[i]);
      if(inf>bestI){bestI=inf; best=i;}
    }
    return best;
  }

  function answer(respIndex){
    const newAdmin=[...admin, currentIdx];
    const newResps=[...resps, { idx: currentIdx, respIndex }];
    setAdmin(newAdmin); setResps(newResps);

    const {theta:th,se:s} = eap(newResps);
    setTheta(th); setSe(s);

    const answered=newResps.length;
    if ((answered>=minItems && s<=targetSE) || answered>=maxItems){
      const tScore=Math.round(50+10*th);
      const entry={domain,tScore,se:Math.round(s*100)/100};
      setFinals(prev=>[...prev, entry]);
      if (domainIndex<domains.length-1){ setDomainIndex(i=>i+1); }
      else { setSummary(true); }
      return;
    }
    setCurrentIdx(nextIndex(th));
  }

  // donut progress for current domain
  const totalSteps=maxItems;
  const currentSteps=resps.length;
  const pct=currentSteps/totalSteps;
  const size=112, r=46, C=2*Math.PI*r;

  if (summary){
    const data={ labels: finals.map(f=>f.domain), datasets:[{ label:"T-scores", data: finals.map(f=>f.tScore) }] };
    return (
      <div className="min-h-screen hero flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-6xl space-y-6">
          <header className="header-blur rounded-3xl px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div>
              <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight">Health Survey Summary</h1>
              <p className="text-lg text-slate-600">Texas Spine and Scoliosis, Austin TX</p>
            </div>
          </header>

          <section className="card p-6">
            <div className="text-sm font-semibold text-slate-700 mb-3">Categories</div>
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center px-3 py-1.5 rounded-full text-xs text-white bg-emerald-600">None–Mild / Above Avg</span>
              <span className="inline-flex items-center px-3 py-1.5 rounded-full text-xs text-white bg-sky-600">Average</span>
              <span className="inline-flex items-center px-3 py-1.5 rounded-full text-xs text-white bg-amber-600">Moderate / Mild Lim.</span>
              <span className="inline-flex items-center px-3 py-1.5 rounded-full text-xs text-white bg-rose-600">Severe / Mod–Sev Lim.</span>
            </div>
          </section>

          <section className="card p-6">
            <Bar data={data} />
          </section>

          <section className="card p-0 overflow-hidden">
            <table className="min-w-full text-left">
              <thead className="bg-slate-50 text-slate-600 text-sm uppercase tracking-wide">
                <tr>
                  <th className="py-3 px-5">Domain</th>
                  <th className="py-3 px-5">T-score</th>
                  <th className="py-3 px-5">Category</th>
                  <th className="py-3 px-5">Brief explanation</th>
                </tr>
              </thead>
              <tbody className="text-base">
                {finals.map((e,i)=>{
                  const cat=categoryFor(e.domain,e.tScore);
                  const alert = ( (symptomDomains.has(e.domain) && e.tScore>=65) || (functionDomains.has(e.domain) && e.tScore<35) );
                  return (
                    <tr key={i} className={`border-t ${alert? "bg-rose-50":""}`}>
                      <td className="py-4 px-5 font-semibold">{e.domain}</td>
                      <td className={`py-4 px-5 font-bold ${alert? "text-rose-700":"text-indigo-700"}`}>{e.tScore} <span className="opacity-60 text-sm">(SE {e.se})</span></td>
                      <td className="py-4 px-5"><span className={`inline-flex items-center px-3 py-1.5 rounded-full text-sm text-white ${cat.color}`}>{cat.label}</span></td>
                      <td className="py-4 px-5 text-slate-700">{interpret(e.domain,e.tScore)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <section className="flex flex-wrap gap-3 justify-center">
            <button className="btn" onClick={()=>{
              const doc=new jsPDF();
              doc.setFontSize(18); doc.text("Texas Spine and Scoliosis, Austin TX",20,20);
              doc.setFontSize(14); doc.text("PROMIS-style CAT Results",20,30);
              finals.forEach((e,i)=>{
                const y=45+i*24; const cat=categoryFor(e.domain,e.tScore).label;
                doc.setFontSize(12); doc.text(`${e.domain}: T-score ${e.tScore} (${cat}) (SE ${e.se})`,20,y);
                doc.setFontSize(10); doc.text(doc.splitTextToSize(interpret(e.domain,e.tScore),170),20,y+8);
              });
              doc.save("PROMIS_style_results.pdf");
            }}>Export PDF</button>
            <button className="btn" onClick={()=> window.location.href="mailto:?subject=Survey Results - Texas Spine and Scoliosis&body=Please see the attached results or the on-screen summary."}>Email Results</button>
            <button className="btn" onClick={()=> window.print()}>Print</button>
            <button className="btn btn-cta" onClick={()=> window.location.href="https://texasspineandscoliosis.com/"}>Submit & Finish</button>
          </section>

          <p className="text-center text-lg text-slate-600">Thank you for taking the survey.</p>
        </div>
      </div>
    );
  }

  const item = bank[(currentIdx ?? 0)];
  return (
    <div className="min-h-screen hero p-6 sm:p-10">
      <div className="w-full max-w-6xl mx-auto space-y-8">
        <header className="header-blur rounded-3xl px-6 py-6 flex flex-col items-center text-center">
          <h1 className="text-5xl sm:text-6xl font-extrabold tracking-tight">Health Survey</h1>
          <p className="text-xl text-slate-600 mt-1">Texas Spine and Scoliosis</p>
          <div className="mt-4">
            <span className="inline-flex items-center px-4 py-2 rounded-full text-sm font-medium bg-white border border-slate-200 text-slate-700">
              {domains[domainIndex]}
            </span>
          </div>
        </header>

        <main className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <section className="md:col-span-2 card p-8 sm:p-12 text-center">
            <div className="text-2xl sm:text-4xl font-semibold leading-snug mb-8">{item.prompt}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {responseOptions.map((label, idx)=>(
                <button key={label} className="btn btn-primary py-5 text-lg" onClick={()=> answer(idx)}>{label}</button>
              ))}
            </div>
          </section>

          <aside className="card p-8 flex flex-col items-center justify-center gap-3">
            <svg width="120" height="120" style={{transform:"rotate(-90deg)"}}>
              <circle cx="60" cy="60" r="46" className="donut-bg" strokeWidth="12" fill="transparent"/>
              <circle cx="60" cy="60" r="46" className="donut-fg" strokeWidth="12" strokeLinecap="round" fill="transparent"
                strokeDasharray={2*Math.PI*46} strokeDashoffset={(2*Math.PI*46)*(1-pct)} />
            </svg>
            <div className="text-2xl font-bold">{Math.round(pct*100)}%</div>
            <div className="text-sm text-slate-500">Adaptive questions based on your answers.</div>
          </aside>
        </main>
      </div>
    </div>
  );
}
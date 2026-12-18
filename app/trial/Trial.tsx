"use client";

import { useEffect, useRef, useState } from "react";
import { defaultSlots, defaultTables } from "@/lib/defaults";
import { sampleUserRows as people } from "@/lib/sample";
import { boundaries, conflict, firstGap, type Booking } from "@/lib/quarter";
import { todayTokyo } from "@/lib/dates";
import "./trial.css";

const seats = defaultTables.flatMap(t => t.seats.map(n=>({n, label:t.label+" "+n+"番"})));
const nameOf = (p:number) => people.find(x=>x.number===p)?.name;
const seatName = (seat:number) => seats.find(x=>x.n===seat)?.label;
const storage = "makoto.quarter.demo.1";
type Plans = Record<string,Booking[]>;
type Editor = { index:number; item:Booking; target:number; split:number };

function sample(count:number):Booking[] {
  const half=count/2;
  return [[1,1,0,half],[1,13,half,count],[2,6,0,count],[3,2,1,count],[4,5,0,count],
    [5,1,half,count],[6,7,0,count],[7,8,0,half],[8,9,0,count],[9,10,0,count],
    [10,11,0,count],[11,19,0,count],[12,23,0,count],[13,25,0,count]]
    .map(([person,seat,start,end])=>({person,seat,start,end}));
}

export default function Trial() {
  const [date,setDate]=useState("");
  const [hour,setHour]=useState(1);
  const [plans,setPlans]=useState<Plans>({});
  const [past,setPast]=useState<Booking[][]>([]);
  const [editor,setEditor]=useState<Editor|null>(null);
  const [note,setNote]=useState("");
  const [over,setOver]=useState(0);
  const dialog=useRef<HTMLDialogElement>(null);
  const slot=defaultSlots[hour];
  const times=boundaries(slot.label);
  const count=times.length-1;
  const key=date+"/"+slot.id;
  const rows=plans[key] ?? sample(count);
  const span=(r:Booking)=>times[r.start]+"〜"+times[r.end];
  useEffect(()=>{
    try { setPlans(JSON.parse(localStorage.getItem(storage) || "{}")); }
    catch {setNote("ブラウザの保存データを読み込めませんでした。");}
    setDate(todayTokyo());
  },[]);
  useEffect(()=>{if(editor && !dialog.current?.open) dialog.current?.showModal();},[editor]);
  function save(next:Booking[],undo=false) {
    const updated={...plans,[key]:next};
    try {localStorage.setItem(storage,JSON.stringify(updated));setNote("このブラウザに保存しました");}
    catch {setNote("保存できません。変更はこの画面のみです。");}
    setPlans(updated);
    setPast(undo ? past.slice(0,-1) : [...past.slice(-19),rows]);
    setEditor(null);
  }
  function open(seat:number,index=-1,target=0) {
    const gap=firstGap(rows,seat,count);
    const person=people.find(p=>!rows.some(r=>r.person===p.number && r.end>gap.start && r.start<gap.end));
    const item=rows[index] ?? {person:person?.number ?? 1,seat,...gap};
    setEditor({index,item,target,split:item.start});
  }
  function changeSlot(){setPast([]);setNote("");}
  if(!date) return <p>読み込み中…</p>;
  const item=editor?.item;
  const remaining=rows.filter((_,i)=>i!==editor?.index);
  const proposal = editor && item ? [...remaining,...(editor.target ?
    [...(editor.split>item.start ? [{...item,end:editor.split}] : []),
      {...item,seat:editor.target,start:editor.split}] : [item])] : [];
  const warning = conflict(proposal,count);
  function edit(patch:Partial<Booking>){
    if(editor) setEditor({...editor,item:{...editor.item,...patch},target:0,split:patch.start??editor.item.start});
  }
  return <main className="qt">
    <header><div><b>松前</b>　座席配置 <small>試作・架空の名簿</small></div>
      <label>利用日　<input aria-label="利用日" type="date" value={date} onChange={e=>{if(e.target.value){changeSlot();setDate(e.target.value);}}}/></label>
    </header>
    <nav aria-label="時間帯">{defaultSlots.map((s,i)=><button key={s.id} aria-pressed={hour===i}
      onClick={()=>{if(i!==hour){changeSlot();setHour(i);}}}>{s.label.replace("-","〜")}</button>)}</nav>
    <div className="qt-tools">
      <strong>{new Set(rows.map(r=>r.person)).size}人の予定</strong>
      <span>空席の＋で追加、名前で時間変更・卓移動。別の席へドラッグもできます。</span>
      <button disabled={!past.length} onClick={()=>save(past[past.length-1],true)}>元に戻す</button>
      <button onClick={()=>save(sample(count))}>この枠を見本に戻す</button>
    </div>
    <div className="qt-floor">
    {defaultTables.map(t=><section key={t.id} className={"qt-table qt-"+t.id}>
      <h2>{t.label}</h2>
      <div style={{gridTemplateColumns:"repeat("+t.cols+",minmax(0,1fr))"}}>
        {t.seats.map(n=>{
          const list=rows.filter(r=>r.seat===n).sort((a,b)=>a.start-b.start);
          const gap=firstGap(rows,n,count);
          return <div key={n} className={"qt-seat"+(over===n?" qt-over":"")}
            onDragOver={e=>{if(e.dataTransfer.types.includes("application/x-seat-index")){e.preventDefault();setOver(n);}}}
            onDrop={e=>{e.preventDefault();setOver(0);const raw=e.dataTransfer.getData("application/x-seat-index");
              const idx=Number(raw);if(raw && rows[idx] && rows[idx].seat!==n) open(rows[idx].seat,idx,n);}}>
            <div className="qt-number">{n}番</div>
            {list.map(r=><button className={"qt-person"+(r.start===0&&r.end===count?"":" qt-short")}
              key={r.start} draggable onDragStart={e=>{e.dataTransfer.setData("application/x-seat-index",String(rows.indexOf(r)));e.dataTransfer.effectAllowed="move";}}
              onDragEnd={()=>setOver(0)} onClick={()=>open(n,rows.indexOf(r))}>
              {nameOf(r.person)}{(r.start!==0||r.end!==count)&&<small>{span(r)}</small>}</button>)}
            {gap.start<count && <button className="qt-add" aria-label={seatName(n)+"に追加"} onClick={()=>open(n)}>＋{!list.length && " 空席"}</button>}
          </div>;
        })}
      </div>
    </section>)}
    </div>
    <footer><span>時刻なし ＝ 枠全体の利用　｜　各日・各枠は見本から開始</span><span role="status">{note||"このブラウザだけに保存"}</span></footer>
    {editor && item && <dialog ref={dialog} aria-labelledby="qt-title" onCancel={()=>setEditor(null)}>
      <div className="qt-form">
      <small>{date}　{slot.label}</small>
      <h2 id="qt-title">{seatName(item.seat)}　{editor.index<0?"予定を追加":"予定を編集"}</h2>
      <label>利用者<select value={item.person} onChange={e=>edit({person:Number(e.target.value)})}>
        {people.map(p=><option key={p.id} value={p.number}>{p.name}</option>)}</select></label>
      <div className="qt-pair">
      <label>開始<select value={item.start} onChange={e=>{const start=Number(e.target.value);edit({start,end:Math.max(start+1,item.end)});}}>
        {times.slice(0,-1).map((time,i)=><option value={i} key={time}>{time}</option>)}</select></label>
      <label>終了<select value={item.end} onChange={e=>edit({end:Number(e.target.value)})}>
        {times.map((time,i)=>i>item.start&&<option value={i} key={time}>{time}</option>)}</select></label>
      </div>
      {editor.index>=0&&<div className="qt-pair">
        <label>移動先<select value={editor.target} onChange={e=>setEditor({...editor,target:Number(e.target.value)})}>
          <option value={0}>移動なし</option>{seats.filter(s=>s.n!==item.seat).map(s=><option key={s.n} value={s.n}>{s.label}</option>)}</select></label>
        <label>移動時刻<select disabled={!editor.target} value={editor.split} onChange={e=>setEditor({...editor,split:Number(e.target.value)})}>
          {times.map((time,i)=>i>=item.start&&i<item.end&&<option key={time} value={i}>{time}{i===item.start?"（全時間）":""}</option>)}</select></label>
      </div>}
      <div className="qt-review" aria-live="polite">{proposal.slice(remaining.length).map(r=><div key={r.start}>{seatName(r.seat)}　{span(r)}</div>)}
        {warning&&<strong role="alert">{warning}</strong>}</div>
      <div className="qt-actions">
        {editor.index>=0&&<button className="qt-remove" onClick={()=>save(remaining)}>予定を削除</button>}
        <button onClick={()=>setEditor(null)}>キャンセル</button>
        <button className="qt-save" disabled={!!warning} onClick={()=>save(proposal)}>保存</button>
      </div></div>
    </dialog>}
  </main>;
}

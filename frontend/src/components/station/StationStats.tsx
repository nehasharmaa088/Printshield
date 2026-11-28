import { FileText, Inbox, Printer, ShieldCheck } from 'lucide-react';
export function StationStats({jobs, history}: {jobs: {status:string; received:boolean; printedHere:boolean; purged:boolean}[]; history:boolean}) {
  const items = history ? [
    {name:'Files received', value:jobs.filter(j => j.received).length, detail:'One-time claims', icon:Inbox},
    {name:'Print releases', value:jobs.filter(j => j.printedHere).length, detail:'Released jobs', icon:Printer},
    {name:'Expired files', value:jobs.filter(j => j.purged).length, detail:'Removed from station', icon:ShieldCheck},
    {name:'Downloads', value:0, detail:'Direct printing only', icon:FileText},
  ] : [
    {name:'Incoming jobs', value:jobs.filter(j => j.status === 'PENDING' || j.status === 'WAITING').length, detail:'Awaiting release', icon:Inbox},
    {name:'Active prints', value:jobs.filter(j => ['PRINTING','SUBMITTING','DEMO_PRINTING'].includes(j.status)).length, detail:'Printer queue', icon:Printer},
    {name:'Completed jobs', value:jobs.filter(j => ['PRINTED','DEMO_COMPLETED'].includes(j.status)).length, detail:'Finished jobs', icon:FileText},
    {name:'Expired files', value:jobs.filter(j => j.purged).length, detail:'File and key removed', icon:ShieldCheck},
  ];
  return <div className="station-stats">{items.map(({name,value,detail,icon:Icon}) =>
    <article key={name}><Icon/><small>{name}</small><strong>{value}</strong><span>{detail}</span></article>)}</div>;
}

using System;
using System.Collections.Generic;
using System.Linq;
using D = System.Collections.Generic.Dictionary<string,object>;

// Account names in the legacy card are resolved only against the account directory.
// Resource names identify rows within the project's roster; they never identify a person.
public sealed class AssignmentEngine {
    public sealed class Person {
        public string Sid, Account, Email, DisplayName;
        public bool Enabled;
    }
    public sealed class Change {
        public string project, task, sid, direction, action;
    }
    public readonly List<Change> Changes = new List<Change>();
    public readonly HashSet<string> Notices = new HashSet<string>();
    readonly Dictionary<string,Person> accounts;
    readonly Dictionary<string,Person> sids;
    public Func<Person,bool> AllowNew = p=>true;
    public AssignmentEngine(IEnumerable<Person> people) {
        accounts=people.GroupBy(p=>p.Account,StringComparer.OrdinalIgnoreCase).Where(g=>g.Count()==1).ToDictionary(g=>g.Key,g=>g.Single(),StringComparer.OrdinalIgnoreCase);
        sids=people.ToDictionary(p=>p.Sid,StringComparer.Ordinal);
    }
    public static string Str(D row,string key) { object v;return row.TryGetValue(key,out v)?Convert.ToString(v):""; }
    public static IEnumerable<D> Rows(D row,string key) {object v;return row.TryGetValue(key,out v)?((object[])v).Cast<D>():Enumerable.Empty<D>();}
    public static string TaskKey(D t){return Str(t,"key")!=""?Str(t,"key"):"original-"+Str(t,"id");}
    static string Id(){return Guid.NewGuid().ToString("D");}
    static readonly StringComparer CI=StringComparer.OrdinalIgnoreCase;
    static bool Same(string a,string b){return CI.Equals(a,b);}
    static List<string> Names(D t){return Str(t,"resource").Split(',').Select(x=>x.Trim()).Where(x=>x.Length>0).Distinct(CI).ToList();}
    static List<string> Users(D c){object v;return c.TryGetValue("assignees",out v)?((object[])v).Cast<string>().ToList():new List<string>();}
    static IEnumerable<D> Cards(D p){return Rows(p,"boards").SelectMany(b=>Rows(b,"cards"));}
    static bool Work(D r){return (Str(r,"kind")==""||Str(r,"kind")=="Work")&&!Same(Str(r,"generic"),"Yes");}
    static double DefaultUnits(D p){return p.ContainsKey("defaultAssignmentUnits")?Convert.ToDouble(p["defaultAssignmentUnits"]):100;}
    public static bool IsEditor(string role){return role=="Editor"||role=="Manager"||role=="Administrator";}
    public static void Require(string role,bool admin){if(admin?role!="Administrator":!IsEditor(role))throw new UnauthorizedAccessException();}
    Person Account(string name){Person p;return accounts.TryGetValue(name,out p)?p:null;}
    bool Enabled(Person p){return p.Enabled && AllowNew(p);}
    // Preserve prior SID bindings across account renames. Never resolve a display label.
    void RestoreIdentity(D prior,D card){
        var list=Users(card);bool changed=false;
        foreach(var pair in Rows(prior,"assignmentAccounts")){
            Person person;if(!sids.TryGetValue(Str(pair,"sid"),out person))continue;
            int i=list.FindIndex(n=>Same(n,Str(pair,"account")));
            if(i>=0&&!Same(list[i],person.Account)){list[i]=person.Account;changed=true;}
        }
        if(changed)card["assignees"]=list.Distinct(CI).ToArray();
    }
    public void RemoveAccount(D project,string sid){
        var roster=Rows(project,"roster").Where(r=>Str(r,"accountSid")==sid).ToList();Person person;sids.TryGetValue(sid,out person);
        foreach(var t in Rows(project,"tasks")){
            var before=Names(t);var after=before.Where(n=>!roster.Any(r=>Same(n,Str(r,"name")))).ToList();
            if(before.Count!=after.Count){t["resource"]=String.Join(", ",after);UpdateUnits(project,t,before,after);Changes.Add(new Change{project=Str(project,"key"),task=TaskKey(t),sid=sid,direction="Account removed",action="removed"});}
        }
        foreach(var c in Cards(project)){
            var refs=Rows(c,"assignmentAccounts").ToList();
            var aliases=refs.Where(r=>Str(r,"sid")==sid).Select(r=>Str(r,"account")).ToList();if(person!=null)aliases.Add(person.Account);
            var kept=Users(c).Where(n=>!aliases.Contains(n,CI)).ToArray();
            if(kept.Length!=Users(c).Count){c["assignees"]=kept;c["assignmentAccounts"]=refs.Where(r=>Str(r,"sid")!=sid).ToArray();
                Changes.Add(new Change{project=Str(project,"key"),task=Str(c,"id"),sid=sid,direction="Account removed",action="removed"});}
        }
        foreach(var r in roster)r.Remove("accountSid");
    }
    void Log(D project,D task,Person user,string direction,bool add){
        Changes.Add(new Change{project=Str(project,"key"),task=TaskKey(task),sid=user.Sid,direction=direction,action=add?"added":"removed"});
    }
    static D Resource(D project,string name){return Rows(project,"roster").SingleOrDefault(r=>Same(Str(r,"name"),name));}
    static string EnsureId(D r){if(Str(r,"resourceId")=="")r["resourceId"]=Id();return Str(r,"resourceId");}
    D CreateResource(D p,Person person){
        var roster=Rows(p,"roster").ToList();var resource=roster.SingleOrDefault(r=>Str(r,"accountSid")==person.Sid);
        if(resource!=null)return resource;
        string name=String.IsNullOrWhiteSpace(person.DisplayName)||person.DisplayName.Contains(",")?person.Account:person.DisplayName;int suffix=1;
        while(Resource(p,name)!=null)name=person.Account+" ("+(++suffix)+")";
        resource=new D{{"resourceId",Id()},{"accountSid",person.Sid},{"name",name},{"email",person.Email??""},{"kind","Work"},{"generic","No"},{"capacity",8},{"rate",0}};
        roster.Add(resource);p["roster"]=roster.ToArray();return resource;
    }
    public void Link(D project,string resourceName,string sid){
        var r=Resource(project,resourceName);Person user;
        if(r==null||!Work(r)||!sids.TryGetValue(sid,out user)||!Enabled(user))throw new ArgumentException("Choose a named work resource and an enabled account.");
        if(Rows(project,"roster").Any(x=>x!=r && Str(x,"accountSid")==sid)|| (Str(r,"accountSid")!=""&&Str(r,"accountSid")!=sid))throw new ArgumentException("This resource or account already has a link.");
        EnsureId(r);r["accountSid"]=sid;
    }
    static void UpdateUnits(D project,D task,List<string> before,List<string> after){
        var result=new List<D>();var previous=Rows(task,"personAssignments").ToList();
        var oldWorkers=before.Select(n=>Resource(project,n)).Count(r=>r!=null&&!new[]{"Cost","Budget","Material"}.Contains(Str(r,"kind")));
        foreach(var name in after){
            var resource=Resource(project,name);
            if(resource==null||new[]{"Cost","Budget","Material"}.Contains(Str(resource,"kind")))continue;
            string id=EnsureId(resource);var row=previous.SingleOrDefault(x=>Str(x,"resourceId")==id);
            if(row==null)row=new D{{"id",Id()},{"resourceId",id},{"units",before.Contains(name,CI)?100.0/Math.Max(1,oldWorkers):DefaultUnits(project)}};
            row["name"]=name;result.Add(row);
        }
        task["personAssignments"]=result.ToArray();
    }
    // A delta touches every card for this task, including cards on separate boards.
    void ApplyPerson(D p,D t,D[] cards,Person user,bool add,string direction,List<string> names){
        var resource=Rows(p,"roster").SingleOrDefault(r=>Str(r,"accountSid")==user.Sid);
        bool needsResource=add&&(resource==null||!names.Contains(Str(resource,"name"),CI));
        bool needsCard=cards.Any(c=>Users(c).Contains(user.Account,CI)!=add);
        if(add&&!Enabled(user))throw new ArgumentException("This account cannot receive a new assignment.");
        bool changed=false;
        if(needsResource){resource=CreateResource(p,user);names.Add(Str(resource,"name"));changed=true;}
        if(!add&&resource!=null)changed=names.RemoveAll(n=>Same(n,Str(resource,"name")))>0;
        foreach(var c in cards){
            var list=Users(c);if(list.Contains(user.Account,CI)==add)continue;
            if(add)list.Add(user.Account);else list.RemoveAll(n=>Same(n,user.Account));
            c["assignees"]=list.ToArray();changed=true;
        }
        if(changed||needsCard)Log(p,t,user,direction,add);
    }
    public void Apply(D old,D p,bool reconcile,string onlyTask=null){
        var prior=Rows(old,"tasks").ToDictionary(TaskKey);
        var priorCards=Cards(old).ToDictionary(c=>Str(c,"id"));
        var removed=Rows(old,"roster").Where(r=>Str(r,"accountSid")!=""&&!Rows(p,"roster").Any(x=>Str(x,"resourceId")==Str(r,"resourceId"))).ToArray();
        var groups=Cards(p).Where(c=>Str(c,"link")!="").ToLookup(c=>Str(c,"link"));
        foreach(var t in Rows(p,"tasks")){
            if(onlyTask!=null&&TaskKey(t)!=onlyTask)continue;
            var cards=groups[TaskKey(t)].ToArray();if(cards.Length==0)continue;
            D prev;if(!prior.TryGetValue(TaskKey(t),out prev))prev=new D();
            var before=Names(prev);var names=Names(t);bool edited=false;
            foreach(var r in removed){
                if(names.RemoveAll(n=>Same(n,Str(r,"name")))>0)edited=true;
                Person person;if(sids.TryGetValue(Str(r,"accountSid"),out person))ApplyPerson(p,t,cards,person,false,"Resource removed",names);
            }
            // Existing quantities remain unchanged when another worker joins or leaves.
            foreach(var name in before.Except(names,CI).Concat(names.Except(before,CI)).ToArray()){
                edited=true;var r=Resource(p,name)??Resource(old,name);Person user;
                if(r==null||!sids.TryGetValue(Str(r,"accountSid"),out user)){Notices.Add("No linked user for "+name+".");continue;}
                ApplyPerson(p,t,cards,user,names.Contains(name,CI),"Project to Planner",names);
            }
            foreach(var c in cards){
                D priorCard;var former=priorCards.TryGetValue(Str(c,"id"),out priorCard)&&Str(priorCard,"link")==TaskKey(t)?Users(priorCard):new List<string>();
                if(priorCard!=null){
                    var priorCopy=new D(priorCard);RestoreIdentity(priorCard,priorCopy);former=Str(priorCard,"link")==TaskKey(t)?Users(priorCopy):new List<string>();
                    RestoreIdentity(priorCard,c);
                }
                if(priorCard==null||Str(priorCard,"link")!=TaskKey(t)){
                    // On first linking, turn this task's known resource labels into their bound account IDs.
                    var initial=Users(c);
                    foreach(var n in names){
                        var rr=Resource(p,n);Person linked;
                        if(rr==null||!sids.TryGetValue(Str(rr,"accountSid"),out linked)||!Enabled(linked))continue;
                        if(!Same(n,linked.Account)&&Account(n)==null)initial.RemoveAll(v=>Same(v,n));
                        if(!initial.Contains(linked.Account,CI)){initial.Add(linked.Account);Log(p,t,linked,"Project to Planner",true);}
                        edited=true;
                    }
                    c["assignees"]=initial.ToArray();
                }
                var current=Users(c);
                foreach(var account in current.Except(former,CI).Concat(former.Except(current,CI)).ToArray()){
                    // Scheduler edits above have already propagated this membership.
                    var user=Account(account);if(user==null){Notices.Add("No linked account for "+account+".");continue;}
                    bool add=current.Contains(account,CI);
                    if(add&&!Enabled(user))throw new ArgumentException("This account cannot receive a new assignment.");
                    var res=Rows(p,"roster").FirstOrDefault(x=>Str(x,"accountSid")==user.Sid);
                    if(res!=null&&names.Contains(Str(res,"name"),CI)==add && cards.All(k=>Users(k).Contains(account,CI)==add))continue;
                    ApplyPerson(p,t,cards,user,add,"Planner to Project",names);edited=true;
                }
            }
            if(reconcile){
                var union=cards.SelectMany(Users).Select(Account).Where(x=>x!=null).Concat(names.Select(n=>Resource(p,n)).Where(r=>r!=null&&sids.ContainsKey(Str(r,"accountSid"))).Select(r=>sids[Str(r,"accountSid")])).Distinct().ToList();
                foreach(var user in union){var res=Rows(p,"roster").SingleOrDefault(r=>Str(r,"accountSid")==user.Sid);
                    if(res!=null&&names.Contains(Str(res,"name"),CI)&&cards.All(c=>Users(c).Contains(user.Account,CI)))continue;
                    if(!Enabled(user)){Notices.Add("Skipped disabled account "+user.Account+".");continue;}
                    ApplyPerson(p,t,cards,user,true,"Reconcile",names);edited=true;}
            }
            if(edited){t["resource"]=String.Join(", ",names);UpdateUnits(p,t,before,names);}
            foreach(var c in cards){
                var references=Users(c).Select(Account).Where(u=>u!=null).Select(u=>new D{{"sid",u.Sid},{"account",u.Account}}).ToArray();
                if(edited||reconcile||c.ContainsKey("assignmentAccounts"))c["assignmentAccounts"]=references;
            }
        }
    }
}

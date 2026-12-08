using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Linq;
using System.Web.Script.Serialization;
using System.Collections;
using System.Reflection;
using D=System.Collections.Generic.Dictionary<string,object>;

public sealed class AssignmentStore {
    public readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=4000000};
    readonly SqlConnection db;readonly SqlTransaction tx;
    public readonly AssignmentEngine Engine;
    public readonly List<AssignmentEngine.Person> People=new List<AssignmentEngine.Person>();
    public bool Enabled;
    public AssignmentStore(SqlConnection connection,SqlTransaction transaction){
        db=connection;tx=transaction;
        using(var c=Command("dbo.AssignmentSyncState"))using(var r=c.ExecuteReader()){
            r.Read();Enabled=r.GetBoolean(0);r.NextResult();
            // Local accounts: Sid, username, role ('' when disabled), full name, email.
            while(r.Read())People.Add(new AssignmentEngine.Person{Sid=r.GetString(0),Account=r.GetString(1),Enabled=r.GetString(2)!=""&&r.GetString(2)!="Blocked",
                DisplayName=r.IsDBNull(3)?"":r.GetString(3),Email=r.IsDBNull(4)?"":r.GetString(4)});
        }
        Engine=new AssignmentEngine(People);
        Engine.AllowNew=p=>p.Enabled;
    }
    public SqlCommand Command(string proc){return new SqlCommand(proc,db,tx){CommandType=CommandType.StoredProcedure};}
    public object[] Read(out Guid revision){
        using(var c=Command("dbo.ReadWorkspace"))using(var r=c.ExecuteReader()){if(!r.Read())throw new InvalidOperationException("Workspace unavailable.");
            revision=r.GetGuid(0);return (object[])Json.DeserializeObject(r.GetString(1));}
    }
    public static string ProjectKey(D p,int i){string k=AssignmentEngine.Str(p,"key");return k==""?"original-"+i:k;}
    public static D Project(object[] items,string key){return items.Cast<D>().Where((p,i)=>ProjectKey(p,i)==key).Single();}
    static void Protect(D old,D next){
        // Links are created only inside this service. Ordinary saves can retain or remove roster rows.
        var links=AssignmentEngine.Rows(old,"roster").Where(x=>AssignmentEngine.Str(x,"accountSid")!="").ToDictionary(x=>AssignmentEngine.Str(x,"resourceId"));
        var ids=new HashSet<string>();
        foreach(var r in AssignmentEngine.Rows(next,"roster")){
            var id=AssignmentEngine.Str(r,"resourceId");var sid=AssignmentEngine.Str(r,"accountSid");D previous;
            if(id!=""&&!ids.Add(id))throw new ArgumentException("Duplicate resource ID.");
            if(sid!=""&&(!links.TryGetValue(id,out previous)||sid!=AssignmentEngine.Str(previous,"accountSid")||AssignmentEngine.Str(previous,"name")!=AssignmentEngine.Str(r,"name")))throw new ArgumentException("Use the administrator resource linking command.");
            if(links.TryGetValue(id,out previous)&&sid!=AssignmentEngine.Str(previous,"accountSid"))throw new ArgumentException("The resource link was changed outside the linking command.");
        }
    }
    public void Process(object[] before,object[] after,bool reconcile){
        var projects=before.Cast<D>().Select((p,i)=>new{p,k=ProjectKey(p,i)}).ToDictionary(x=>x.k,x=>x.p);
        foreach(var p in after.Cast<D>()){
            D old;if(!projects.TryGetValue(AssignmentEngine.Str(p,"key"),out old)){
                old=new D();
                foreach(var resource in AssignmentEngine.Rows(p,"roster")){resource.Remove("resourceId");resource.Remove("accountSid");}
            }
            Protect(old,p);
            // Keep assignment IDs, quantities, and account bindings server-owned on the bulk endpoint.
            object priorValue;
            if(old.TryGetValue("defaultAssignmentUnits",out priorValue))p["defaultAssignmentUnits"]=priorValue;else p.Remove("defaultAssignmentUnits");
            var previousTasks=AssignmentEngine.Rows(old,"tasks").ToDictionary(AssignmentEngine.TaskKey);
            foreach(var task in AssignmentEngine.Rows(p,"tasks")){
                D prev;if(previousTasks.TryGetValue(AssignmentEngine.TaskKey(task),out prev)&&prev.TryGetValue("personAssignments",out priorValue))task["personAssignments"]=priorValue;
                else task.Remove("personAssignments");
            }
            var priorCards=AssignmentEngine.Rows(old,"boards").SelectMany(b=>AssignmentEngine.Rows(b,"cards")).ToDictionary(c=>AssignmentEngine.Str(c,"id"));
            foreach(var card in AssignmentEngine.Rows(p,"boards").SelectMany(b=>AssignmentEngine.Rows(b,"cards"))){
                D prev;if(priorCards.TryGetValue(AssignmentEngine.Str(card,"id"),out prev)&&prev.TryGetValue("assignmentAccounts",out priorValue))card["assignmentAccounts"]=priorValue;
                else card.Remove("assignmentAccounts");
            }
            if(Enabled && (reconcile||Json.Serialize(old)!=Json.Serialize(p)))Engine.Apply(old,p,reconcile);
        }
    }
    public bool Write(object[] after,Guid revision,string actor){
        BoardSchema.Validate(after);
        using(var c=Command("dbo.CountySave")){
            c.Parameters.AddWithValue("@revision",revision);c.Parameters.Add("@payload",SqlDbType.NVarChar,-1).Value=Json.Serialize(after);c.Parameters.AddWithValue("@actor",actor);
            if(Convert.ToInt32(c.ExecuteScalar())!=1)return false;
        }
        Audit(actor);return true;
    }
    public bool Patch(object[] before,object[] after,Guid revision,string actor){
        var ops=new List<object>();
        Action<string,object,object> add=(path,a,b)=>{if(Json.Serialize(a)!=Json.Serialize(b))ops.Add(new{path=path,value=b});};
        for(int i=0;i<before.Length;i++){
            var a=(D)before[i];var b=(D)after[i];string path="$["+i+"]";
            add(path+".roster",AssignmentEngine.Rows(a,"roster").ToArray(),AssignmentEngine.Rows(b,"roster").ToArray());
            var tasks=AssignmentEngine.Rows(a,"tasks").ToArray();int j=0;
            foreach(var t in AssignmentEngine.Rows(b,"tasks")){add(path+".tasks["+j+"]",tasks[j],t);j++;}
            var boards=AssignmentEngine.Rows(a,"boards").ToArray();j=0;
            foreach(var board in AssignmentEngine.Rows(b,"boards")){
                var cards=AssignmentEngine.Rows(boards[j],"cards").ToArray();int k=0;
                foreach(var card in AssignmentEngine.Rows(board,"cards")){add(path+".boards["+j+"].cards["+k+"]",cards[k],card);k++;}j++;
            }
        }
        BoardSchema.Validate(after);
        using(var c=Command("dbo.AssignmentPatch")){
            c.Parameters.AddWithValue("@revision",revision);c.Parameters.Add("@ops",SqlDbType.NVarChar,-1).Value=Json.Serialize(ops);c.Parameters.AddWithValue("@actor",actor);
            if(Convert.ToInt32(c.ExecuteScalar())!=1)return false;
        }
        Audit(actor);return true;
    }
    void Audit(string actor){
        if(Engine.Changes.Count>0)using(var c=Command("dbo.AssignmentSyncLog")){
            c.Parameters.AddWithValue("@actor",actor);c.Parameters.Add("@entries",SqlDbType.NVarChar,-1).Value=Json.Serialize(Engine.Changes);c.ExecuteNonQuery();
        }
    }
}

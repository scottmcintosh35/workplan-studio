<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<%@ Import Namespace="System.Linq" %>
<%@ Import Namespace="System.Collections.Generic" %>
<%@ Import Namespace="System.Web.Script.Serialization" %>
<script runat="server">
void Fail(int code,string message){Response.StatusCode=code;Response.TrySkipIisCustomErrors=true;Response.Write(new JavaScriptSerializer().Serialize(new{error=message}));}
void Page_Load(object sender,EventArgs e){
 Response.Cache.SetCacheability(HttpCacheability.NoCache);Response.ContentType="application/json";
 var actor=Context.User;var role=PlannerAccess.Resolve(actor);bool post=Request.HttpMethod=="POST";string op=Request.QueryString["op"]??"status";
 if(!post&&Request.HttpMethod!="GET"){Fail(405,"Unsupported method.");return;}
 if(String.IsNullOrEmpty(role)){Fail(403,"Planner access required.");return;}
 if((op!="status"&&!post)||(post&&Request.Headers["X-Meridian"]!="assignment")){Fail(403,"Use the planner assignment controls.");return;}
 try{using(var db=new SqlConnection(PlannerAccess.Connection)){db.Open();
 using(var tx=db.BeginTransaction()){
 var s=new AssignmentStore(db,tx);
 if(op=="status"){Response.Write(s.Json.Serialize(new{enabled=s.Enabled,admin=role=="Administrator",directory=role=="Administrator"?s.People.Select(person=>new{sid=person.Sid,account=person.Account}).ToArray():null,users=role=="Administrator"?s.People.Where(person=>person.Enabled).Select(person=>new{sid=person.Sid,account=person.Account}).ToArray():null}));return;}
 AssignmentEngine.Require(role,op!="edit");
 if(op=="setting"){using(var c=s.Command("dbo.AssignmentSyncSet")){
 c.Parameters.AddWithValue("@enabled",Boolean.Parse(Request.Form["enabled"]));c.Parameters.AddWithValue("@actorSid",PlannerAccess.Sid(actor));c.Parameters.AddWithValue("@inherited",PlannerAccess.Inherited(actor));c.ExecuteNonQuery();}
 tx.Commit();Response.Write("true");return;}
 if(!s.Enabled){Fail(409,"Assignment sync is off. Reload the workspace.");return;}
 Guid rev;var before=s.Read(out rev);var after=(object[])s.Json.DeserializeObject(s.Json.Serialize(before));
 if(op=="retire"){
   string sid=Request.Form["sid"]??"";if(!System.Text.RegularExpressions.Regex.IsMatch(sid,@"\Alocal:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z"))throw new ArgumentException("Choose an account.");
   foreach(System.Collections.Generic.Dictionary<string,object> project in after)s.Engine.RemoveAccount(project,sid);
   if(!s.Patch(before,after,rev,actor.Identity.Name)){Fail(409,"Workspace changed; retry cleanup.");return;}
   tx.Commit();Response.Write("true");return;
 }
 string key=Request.Form["project"];var p=AssignmentStore.Project(after,key);var old=AssignmentStore.Project(before,key);
 if(op=="preview"||op=="reconcile"){
   if(op=="reconcile"&&Request.Form["revision"]!=rev.ToString()){Fail(409,"Workspace changed. Preview again.");return;}
   s.Engine.Apply(old,p,true);
   var token=Convert.ToBase64String(System.Security.Cryptography.SHA256.Create().ComputeHash(System.Text.Encoding.UTF8.GetBytes(s.Json.Serialize(s.Engine.Changes))));
   if(op=="preview"){Response.Write(s.Json.Serialize(new{revision=rev,confirmation=token,changes=s.Engine.Changes,notices=s.Engine.Notices}));return;}
   if(Request.Form["confirmation"]!=token){Fail(409,"The proposed additions changed. Preview again.");return;}
   using(var backup=s.Command("dbo.AssignmentRequireBackup")){backup.Parameters.AddWithValue("@revision",rev);backup.ExecuteNonQuery();}
 }else if(op=="link"){
   s.Engine.Link(p,Request.Form["name"],Request.Form["sid"]);
 }else if(op=="edit"){
   string id=Request.Form["id"],kind=Request.Form["kind"],affected=null;var values=s.Json.Deserialize<string[]>(Request.Form["values"]);
   if(values==null||values.Length>100||values.Any(n=>String.IsNullOrWhiteSpace(n)||n.Length>256||n.Contains(",")))throw new ArgumentException("Invalid assignees.");
   var names=values.Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
   if(kind=="planner"){var card=AssignmentEngine.Rows(p,"boards").SelectMany(b=>AssignmentEngine.Rows(b,"cards")).Single(c=>AssignmentEngine.Str(c,"id")==id);
    card["assignees"]=names;affected=AssignmentEngine.Str(card,"link");}
   else if(kind=="project"){var task=AssignmentEngine.Rows(p,"tasks").Single(t=>AssignmentEngine.TaskKey(t)==id);task["resource"]=String.Join(", ",names);affected=id;}
   else throw new ArgumentException("Unknown assignment source.");
   s.Engine.Apply(old,p,false,affected);
 }else if(op=="default"){
   decimal units;if(!decimal.TryParse(Request.Form["units"],System.Globalization.NumberStyles.Number,System.Globalization.CultureInfo.InvariantCulture,out units)||units<0||units>1000)throw new ArgumentException("Enter units from 0 to 1000 percent.");
   p["defaultAssignmentUnits"]=units;
   if(!s.Write(after,rev,actor.Identity.Name)){Fail(409,"Workspace changed.");return;}
   tx.Commit();Response.Write("true");return;
 }else if(op=="units"){
   var task=AssignmentEngine.Rows(p,"tasks").Single(t=>AssignmentEngine.TaskKey(t)==Request.Form["id"]);
   var row=AssignmentEngine.Rows(task,"personAssignments").Single(x=>AssignmentEngine.Str(x,"id")==Request.Form["assignment"]);
   decimal units;if(!decimal.TryParse(Request.Form["units"],System.Globalization.NumberStyles.Number,System.Globalization.CultureInfo.InvariantCulture,out units)||units<0||units>1000)throw new ArgumentException("Enter units from 0 to 1000 percent.");
   row["units"]=units;
 }else{Fail(404,"Unknown command.");return;}
 if(!s.Patch(before,after,rev,actor.Identity.Name)){Fail(409,"Workspace changed. Retry the assignment.");return;}
 tx.Commit();Response.Headers["X-Assignment-Sync"]=s.Engine.Changes.Count>0?"updated":"none";
 if(s.Engine.Notices.Count>0)Response.Headers["X-Assignment-Notice"]="unlinked";
 Response.Write(s.Json.Serialize(new{changes=s.Engine.Changes,notices=s.Engine.Notices}));
 }}}
 catch(UnauthorizedAccessException){Fail(403,"Insufficient planner permissions.");}
 catch(ArgumentException ex){Fail(400,ex.Message);}
 catch(InvalidOperationException){Fail(409,"The task, project or resource changed. Reload and retry.");}
 catch(SqlException ex){if(ex.Number==50312)Fail(409,"Ask the server administrator to run tools\\Backup-WorkplanStudio.ps1 -ForReconcile, then apply the preview.");else Fail(503,"Assignment storage is unavailable.");}
}
</script>

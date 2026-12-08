<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<%@ Import Namespace="System.IO" %>
<%@ Import Namespace="System.Web.Script.Serialization" %>
<script runat="server">
// Meridian SQL store v1
static readonly string Connection=PlannerAccess.Connection;
void Reject(int code){ Response.StatusCode=code;Response.TrySkipIisCustomErrors=true; }
void Page_Load(object sender, EventArgs e){
 Response.Cache.SetCacheability(HttpCacheability.NoCache);
 Response.ContentType="application/json";
 var user=Context.User;

 string role=PlannerAccess.Resolve(user);bool edit=PlannerAccess.CanEdit(role);
 if(role==""){Reject(403);return;}
 bool write=Request.HttpMethod=="POST";
 if(!write&&Request.HttpMethod!="GET"){Reject(405);return;}
 var json=new JavaScriptSerializer(){MaxJsonLength=4000000};
 using(var db=new SqlConnection(Connection)){
 try{
 db.Open();
 using(var cmd=db.CreateCommand()){
 cmd.CommandType=CommandType.StoredProcedure;
 if(write){
 if(!edit||Request.Headers["X-Meridian"]!="save"){Reject(403);return;}
 if(Request.Headers["X-Client-Version"]!="county-boards-1"){Reject(428);return;}
 Guid revision;
 if(!Guid.TryParse(Request.Headers["X-Revision"],out revision)){Reject(409);return;}
 string data=new StreamReader(Request.InputStream).ReadToEnd();
 try{var projects=json.DeserializeObject(data) as object[];if(projects==null||data.Length>4000000){Reject(400);return;}BoardSchema.Validate(projects);}catch(ArgumentException){Reject(400);return;}catch(System.Collections.Generic.KeyNotFoundException){Reject(400);return;}
 using(var tx=db.BeginTransaction()){
   var store=new AssignmentStore(db,tx);Guid current;var before=store.Read(out current);
   if(current!=revision){Reject(409);return;}
   var after=(object[])json.DeserializeObject(data);
   try{store.Process(before,after,false);if(!store.Write(after,revision,user.Identity.Name)){Reject(409);return;}}
   catch(ArgumentException ex){Reject(400);Response.Write(json.Serialize(new {error=ex.Message}));return;}
   tx.Commit();if(store.Engine.Changes.Count>0)Response.Headers["X-Assignment-Sync"]="updated";
   if(store.Engine.Notices.Count>0)Response.Headers["X-Assignment-Notice"]="unlinked";
 }
 Response.Write("true");return;
 }
 bool syncEnabled;
 using(var setting=new SqlCommand("dbo.AssignmentSyncState",db)){setting.CommandType=CommandType.StoredProcedure;syncEnabled=Convert.ToBoolean(setting.ExecuteScalar());}
 cmd.CommandText="dbo.ReadWorkspace";
 using(var reader=cmd.ExecuteReader()){
 if(!reader.Read()){Reject(503);return;}
 string header=json.Serialize(new {revision=reader.GetGuid(0).ToString(),edit=edit,assignmentSync=syncEnabled,user=user.Identity.Name});
 Response.Write(header.Substring(0,header.Length-1)+",\"projects\":"+reader.GetString(1)+"}");
 }
 }
 }catch(SqlException){Reject(503);}
 }
}
</script>


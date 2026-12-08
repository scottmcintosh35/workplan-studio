<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<%@ Import Namespace="System.Collections.Generic" %>
<%@ Import Namespace="System.Web.Script.Serialization" %>
<%@ Import Namespace="System.IO" %>
<script runat="server">
JavaScriptSerializer json=new JavaScriptSerializer(){MaxJsonLength=8000000};
void Fail(int code,string msg){Response.StatusCode=code;Response.TrySkipIisCustomErrors=true;Response.Write(json.Serialize(new {error=msg}));}
void Page_Load(object sender,EventArgs e){
 Response.ContentType="application/json";Response.Cache.SetCacheability(HttpCacheability.NoCache);
 string role=PlannerAccess.Resolve(Context.User,true),op=Request.QueryString["op"]??"settings";
 if(role==""){Fail(403,"Access denied.");return;}
 bool post=Request.HttpMethod=="POST";
 if(!post&&Request.HttpMethod!="GET"){Fail(405,"Unsupported method.");return;}
 if(op=="plans"){Server.Transfer("data.aspx",true);return;}
 if(post&&Request.Headers["X-Meridian"]!="board"){Fail(403,"Open Planner to make changes.");return;}
 try{using(var db=new SqlConnection(PlannerAccess.Connection)){db.Open();using(var cmd=db.CreateCommand()){
 cmd.CommandType=CommandType.StoredProcedure;
 if(op=="settings"){
  cmd.CommandText="dbo.BoardSettings";cmd.Parameters.AddWithValue("@sid",PlannerAccess.Sid(Context.User));
  if(post){bool a,d;if(!bool.TryParse(Request.Form["assignment"],out a)||!bool.TryParse(Request.Form["due"],out d)){Fail(400,"Invalid preference.");return;}
  cmd.Parameters.AddWithValue("@assignment",a);cmd.Parameters.AddWithValue("@due",d);}
  var users=new List<string>();bool assignment=true,due=true;
  using(var r=cmd.ExecuteReader()){while(r.Read())users.Add(r.GetString(0));if(r.NextResult()&&r.Read()){assignment=r.GetBoolean(0);due=r.GetBoolean(1);}}
  Response.Write(json.Serialize(new {users,assignment,due,role}));return;
 }
 if(op!="thread"&&op!="download"){Fail(404,"Unknown resource.");return;}
 Guid task;if(!Guid.TryParse(Request.QueryString["task"],out task)){Fail(400,"Invalid task.");return;}
 cmd.CommandText="dbo.BoardThread";cmd.Parameters.AddWithValue("@task",task);cmd.Parameters.AddWithValue("@actor",Context.User.Identity.Name);
 string kind="list";
 if(op=="download"){long id;if(post||!long.TryParse(Request.QueryString["id"],out id)){Fail(400,"Invalid attachment.");return;}
 kind="download";cmd.Parameters.AddWithValue("@id",id);}
 else if(post){
  if(role=="Reader"){Fail(403,"Read-only account.");return;}
  kind=Request.Form["kind"];string body=(Request.Form["body"]??"").Trim();
  if(kind=="file"){var file=Request.Files["file"];if(file==null||file.ContentLength<1||file.ContentLength>1048576){Fail(400,"Choose a file up to 1 MB.");return;}
   body=Path.GetFileName(file.FileName);using(var buffer=new MemoryStream()){file.InputStream.CopyTo(buffer);cmd.Parameters.Add("@bytes",SqlDbType.VarBinary,-1).Value=buffer.ToArray();}}
  else if(kind=="link"){Uri uri;if(!Uri.TryCreate(body,UriKind.Absolute,out uri)||(uri.Scheme!="https"&&uri.Scheme!="http")){Fail(400,"Enter an HTTP or HTTPS URL.");return;}}
  else if(kind!="comment"){Fail(400,"Invalid entry type.");return;}
  if(body.Length<1||body.Length>2000){Fail(400,"Entry must contain 1 to 2000 characters.");return;}cmd.Parameters.AddWithValue("@body",body);
 }
 cmd.Parameters.AddWithValue("@kind",kind);
 using(var r=cmd.ExecuteReader()){
  if(kind=="download"){if(!r.Read()){Fail(404,"Attachment missing.");return;}
   Response.ContentType="application/octet-stream";Response.AddHeader("X-Content-Type-Options","nosniff");Response.AddHeader("Content-Disposition","attachment; filename*=UTF-8''"+Uri.EscapeDataString(r.GetString(0)));Response.BinaryWrite((byte[])r[1]);return;}
  var rows=new List<object>();while(r.Read())rows.Add(new {id=r.GetInt64(0),author=r.GetString(1),time=r.GetDateTime(2).ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),kind=r.GetString(3),body=r.GetString(4)});Response.Write(json.Serialize(rows));}
 }}}catch(SqlException ex){Fail(ex.Number==50301?404:503,ex.Number==50301?"Task no longer available.":"Planner storage unavailable.");}
}
</script>

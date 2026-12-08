<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<%@ Import Namespace="System.IO" %>
<%@ Import Namespace="System.Collections.Generic" %>
<%@ Import Namespace="System.Web.Script.Serialization" %>
<script runat="server">
void Fail(int code){Response.StatusCode=code;Response.TrySkipIisCustomErrors=true;}
List<Dictionary<string,object>> Rows(SqlDataReader r){
 var list=new List<Dictionary<string,object>>();
 while(r.Read()){var item=new Dictionary<string,object>();for(int i=0;i<r.FieldCount;i++){object v=r[i];item[r.GetName(i)]=v is DateTime?((DateTime)v).ToString("yyyy-MM-ddTHH:mm:ss")+"Z":(v==DBNull.Value?null:v);}list.Add(item);}return list;
}
void Page_Load(object sender,EventArgs e){
 Response.Cache.SetCacheability(HttpCacheability.NoCache);Response.ContentType="application/json";
 var user=Context.User;
 string role=PlannerAccess.Resolve(user);bool admin=role=="Administrator",manager=admin||role=="Manager",edit=PlannerAccess.CanEdit(role),staff=edit||role=="Staff";
 if(role==""){Fail(403);return;}
 string op=Request.QueryString["op"],project=Request.QueryString["project"]??"",task=Request.QueryString["task"]??"";
 if(project.Length>100||task.Length>100){Fail(400);return;}
 bool write=op=="undo"||op=="post"||op=="submit"||op=="decide";
 if(Request.HttpMethod!=(write?"POST":"GET")||(write&&Request.Headers["X-Meridian"]!="team")){Fail(400);return;}
 if(write&&(!staff||(op=="undo"&&!edit))){Fail(403);return;}
 var json=new JavaScriptSerializer();
 using(var db=new SqlConnection(PlannerAccess.Connection)){
 try{db.Open();using(var c=db.CreateCommand()){
 c.CommandType=CommandType.StoredProcedure;
 if(op=="hours"){
 c.CommandText="dbo.MeridianHoursList";c.Parameters.AddWithValue("@worker",user.Identity.Name);c.Parameters.AddWithValue("@review",manager);
 using(var r=c.ExecuteReader())Response.Write(json.Serialize(new{review=manager,rows=Rows(r)}));return;
 }
 if(op=="submit"){
 int pn,tn;decimal h;DateTime d;string note=Request.Form["note"]??"";
 if(!int.TryParse(Request.Form["project"],out pn)||pn<1||!int.TryParse(Request.Form["task"],out tn)||tn<0||!decimal.TryParse(Request.Form["hours"],System.Globalization.NumberStyles.Number,System.Globalization.CultureInfo.InvariantCulture,out h)||h<=0||h>24||!DateTime.TryParseExact(Request.Form["date"],"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out d)||note.Length>300){Fail(400);return;}
 Guid current;if(!Guid.TryParse(Request.Headers["X-Revision"],out current)){Fail(409);return;}c.Parameters.AddWithValue("@revision",current);c.CommandText="dbo.CountyHoursSubmit";c.Parameters.AddWithValue("@project",pn);c.Parameters.AddWithValue("@task",tn);c.Parameters.AddWithValue("@worker",user.Identity.Name);c.Parameters.AddWithValue("@date",d);c.Parameters.AddWithValue("@hours",h);c.Parameters.AddWithValue("@note",note);c.ExecuteNonQuery();Response.Write("true");return;
 }
 if(op=="decide"){
 if(!manager){Fail(403);return;}
 if(Request.Form["decision"]!="approve" && Request.Form["decision"]!="reject"){Fail(400);return;} long id;decimal rate;
 if(!long.TryParse(Request.Form["id"],out id)||!decimal.TryParse(Request.Form["rate"],System.Globalization.NumberStyles.Number,System.Globalization.CultureInfo.InvariantCulture,out rate)||rate<0||rate>10000000){Fail(400);return;}
 c.CommandText="dbo.MeridianHoursDecide";c.Parameters.AddWithValue("@id",id);c.Parameters.AddWithValue("@approve",Request.Form["decision"]=="approve");c.Parameters.AddWithValue("@rate",rate);c.Parameters.AddWithValue("@actor",user.Identity.Name);c.ExecuteNonQuery();Response.Write("true");return;
 }
 if(op=="watch"){c.CommandText="dbo.MeridianWatch";using(var r=c.ExecuteReader()){Response.Write(json.Serialize(Rows(r)));}return;}
 if(op=="undo"){Guid rev;if(!Guid.TryParse(Request.Headers["X-Revision"],out rev)){Fail(409);return;}
 long first; string step=Request.Form["first"]; if(step!=null && (!long.TryParse(step,out first)||first<=0)){Fail(400);return;} c.CommandText=step==null?"dbo.MeridianUndo":"dbo.MeridianUndoRange"; if(step!=null)c.Parameters.AddWithValue("@first",long.Parse(step));c.Parameters.AddWithValue("@revision",rev);c.Parameters.AddWithValue("@actor",user.Identity.Name);c.Parameters.AddWithValue("@admin",admin);
 if(Convert.ToInt32(c.ExecuteScalar())!=1){Fail(409);return;}Response.Write("true");return;}
 if(op=="file"){long id;if(!long.TryParse(Request.QueryString["id"],out id)){Fail(400);return;}
 c.CommandText="dbo.MeridianFile";c.Parameters.AddWithValue("@id",id);using(var r=c.ExecuteReader()){if(!r.Read()){Fail(404);return;}
 Response.ContentType="application/octet-stream";Response.AddHeader("Content-Disposition","attachment; filename*=UTF-8''"+Uri.EscapeDataString(r.GetString(0)));Response.BinaryWrite((byte[])r[1]);}return;}
 if(project.Length==0){Fail(400);return;}
 c.Parameters.AddWithValue("@project",project);c.Parameters.AddWithValue("@task",task);
 if(op=="feed"){c.CommandText="dbo.MeridianFeed";using(var r=c.ExecuteReader()){var log=Rows(r);r.NextResult();Response.Write(json.Serialize(new{changes=log,entries=Rows(r),post=staff,undo=edit,admin=admin}));}return;}
 if(op!="post"){Fail(400);return;}
 string msg=(Request.Form["message"]??"").Trim();
 var upload=Request.Files["attachment"];if(upload!=null&&upload.ContentLength==0)upload=null;
 if(msg.Length>2000||(msg.Length==0&&upload==null)){Fail(400);return;}
 if(upload!=null&&upload.ContentLength>3000000){Fail(413);return;}
 string name=upload==null?null:Path.GetFileName(upload.FileName);if(name!=null&&name.Length>160){Fail(400);return;}
 c.CommandText="dbo.CountyPost";c.Parameters.AddWithValue("@actor",user.Identity.Name);c.Parameters.AddWithValue("@text",msg);
 c.Parameters.Add("@name",SqlDbType.NVarChar,160).Value=(object)name??DBNull.Value;
 byte[] bytes=null;if(upload!=null){using(var ms=new MemoryStream()){upload.InputStream.CopyTo(ms);bytes=ms.ToArray();}}
 c.Parameters.Add("@file",SqlDbType.VarBinary,-1).Value=(object)bytes??DBNull.Value;
 c.ExecuteNonQuery();Response.Write("true");
 }}catch(SqlException ex){Fail(ex.Number>=50001&&ex.Number<=50005?409:503);}
 }
}
</script>


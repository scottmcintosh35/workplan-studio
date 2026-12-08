<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<%@ Import Namespace="System.Collections.Generic" %>
<%@ Import Namespace="System.Text.RegularExpressions" %>
<%@ Import Namespace="System.Web.Script.Serialization" %>
<script runat="server">
void Fail(int code){Response.StatusCode=code;Response.TrySkipIisCustomErrors=true;Response.Write("{}");}
void Page_Load(object sender,EventArgs e){
 Response.Cache.SetCacheability(HttpCacheability.NoCache);Response.ContentType="application/json";
 var actor=Context.User;string role=PlannerAccess.Resolve(actor);
 if(role==""){Fail(403);return;}
 string op=Request.QueryString["op"],method=Request.HttpMethod,topic=Request.QueryString["topic"]??"";
 bool admin=role=="Administrator",post=method=="POST";
 if(op!="summary"&&op!="rating"){Fail(404);return;}
 if(method!="GET"&&(!post||op!="rating")){Fail(405);return;}
 if((op=="summary"&&!admin)||(post&&Request.Headers["X-Meridian"]!="help")){Fail(403);return;}
 if(op=="rating"&&(!Regex.IsMatch(topic,@"\A[a-z0-9]+(?:-[a-z0-9]+)*\z")||topic.Length>90||!System.IO.File.Exists(Server.MapPath("~/content/help/"+topic+".md")))){Fail(400);return;}
 try{using(var db=new SqlConnection(PlannerAccess.Connection)){db.Open();using(var cmd=db.CreateCommand()){
 cmd.CommandType=CommandType.StoredProcedure;var json=new JavaScriptSerializer();
 if(op=="summary"){cmd.CommandText="dbo.CountyHelpSummary";var rows=new List<object>();
 using(var r=cmd.ExecuteReader())while(r.Read())rows.Add(new {topic=r.GetString(0),yes=r.GetInt32(1),no=r.GetInt32(2)});
 Response.Write(json.Serialize(rows));return;}
 cmd.CommandText="dbo.CountyHelpRating";cmd.Parameters.Add("@topic",SqlDbType.VarChar,90).Value=topic;
 cmd.Parameters.Add("@sid",SqlDbType.NVarChar,184).Value=PlannerAccess.Sid(actor);
 if(post){string vote=Request.Form["vote"];if(vote!="yes"&&vote!="no"){Fail(400);return;}cmd.Parameters.Add("@vote",SqlDbType.Bit).Value=vote=="yes";}
 object value=cmd.ExecuteScalar();Response.Write(json.Serialize(new {vote=value==null?"":((bool)value?"yes":"no"),admin=admin}));
 }}}catch(SqlException){Fail(503);}
}
</script>

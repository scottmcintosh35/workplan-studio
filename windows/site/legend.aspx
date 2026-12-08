<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Collections.Generic" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<%@ Import Namespace="System.Web.Script.Serialization" %>
<script runat="server">
void Fail(int code){Response.StatusCode=code;Response.TrySkipIisCustomErrors=true;}
void Page_Load(object sender,EventArgs e){
 Response.ContentType="application/json";
 Response.Cache.SetCacheability(HttpCacheability.NoCache);
 Response.Cache.SetNoStore();
 var actor=Context.User;
 if(PlannerAccess.Resolve(actor)==""){Fail(403);return;}
 string surface=Request.QueryString["surface"];
 if(surface!=null&&surface!="planner"&&surface!="project"&&surface!="calendar"&&surface!="gantt"){Fail(400);return;}
 bool write=Request.HttpMethod=="POST";
 if(!write && Request.HttpMethod!="GET"){Fail(405);return;}
 if(write && Request.Headers["X-Meridian"]!="legend"){Fail(403);return;}
 try{
  using(var db=new SqlConnection(PlannerAccess.Connection))
  using(var cmd=new SqlCommand("dbo.CountyLegendPreferences",db)){
   cmd.CommandType=CommandType.StoredProcedure;
   cmd.Parameters.Add("@sid",SqlDbType.NVarChar,184).Value=PlannerAccess.Sid(actor);
   cmd.Parameters.Add("@planner",SqlDbType.Bit).Value=surface=="planner";
   cmd.Parameters.Add("@calendar",SqlDbType.Bit).Value=surface=="calendar";
   if(write){
    string project=Request.Form["project"],action=Request.Form["action"];
    if(String.IsNullOrWhiteSpace(project)||project.Length>240||(action!="hide"&&action!="show"&&action!="import")){Fail(400);return;}
    cmd.Parameters.Add("@project",SqlDbType.NVarChar,240).Value=project;
    cmd.Parameters.Add("@hidden",SqlDbType.Bit).Value=action!="show";
    cmd.Parameters.Add("@import",SqlDbType.Bit).Value=action=="import";
   }
   db.Open();
   var hidden=new List<string>();
   using(var rows=cmd.ExecuteReader())while(rows.Read())hidden.Add(rows.GetString(0));
   Response.Write(new JavaScriptSerializer().Serialize(hidden));
  }
 }catch(SqlException){Fail(503);}
}
</script>

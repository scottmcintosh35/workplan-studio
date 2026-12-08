<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Collections.Generic" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<%@ Import Namespace="System.Web.Script.Serialization" %>
<script runat="server">
void Fail(int code){Response.StatusCode=code;Response.TrySkipIisCustomErrors=true;}
bool ValidScope(string value){return value==null||value=="all"||value=="selected"||value=="custom";}
void Page_Load(object sender,EventArgs e){
 Response.ContentType="application/json";Response.Cache.SetNoStore();
 var actor=Context.User;
 if(PlannerAccess.Resolve(actor)==""){Fail(403);return;}
 bool write=Request.HttpMethod=="POST";
 if(!write&&Request.HttpMethod!="GET"){Fail(405);return;}
 if(write&&Request.Headers["X-Meridian"]!="schedule"){Fail(403);return;}
 var json=new JavaScriptSerializer();
 try{
  using(var db=new SqlConnection(PlannerAccess.Connection))
  using(var cmd=new SqlCommand("dbo.CountyScheduleView",db)){
   cmd.CommandType=CommandType.StoredProcedure;
   cmd.Parameters.Add("@sid",SqlDbType.NVarChar,184).Value=PlannerAccess.Sid(actor);
   if(write){
    string gantt=Request.Form["gantt"],calendar=Request.Form["calendar"],projects=Request.Form["projects"];
    string planner=Request.Form["planner"],plannerProjects=Request.Form["plannerProjects"];
    string action=Request.Form["groupAction"];
    bool remove=action=="delete";
    if(action!=null){
     string old=Request.Form["oldName"],revision=Request.Form["expected"];
     if((action!="edit"&&!remove)||String.IsNullOrWhiteSpace(old)||old.Length>80||revision==null||!System.Text.RegularExpressions.Regex.IsMatch(revision,@"\A[0-9A-Fa-f]{16}\z")||(!remove&&Request.Form["groupName"]==null)){Fail(400);return;}
     cmd.Parameters.Add("@oldName",SqlDbType.NVarChar,80).Value=old;
     cmd.Parameters.Add("@expected",SqlDbType.VarChar,16).Value=revision;
     cmd.Parameters.Add("@remove",SqlDbType.Bit).Value=remove;
    }
    if(!ValidScope(gantt)||!ValidScope(calendar)||(planner!=null&&planner!="plan"&&planner!="all"&&planner!="custom")||(!remove&&gantt==null&&calendar==null&&projects==null&&planner==null&&plannerProjects==null&&Request.Form["ganttProjects"]==null&&Request.Form["calendarProjects"]==null)){Fail(400);return;}
    foreach(string field in new[]{"projects","plannerProjects","ganttProjects","calendarProjects"}){
     string ids=Request.Form[field];if(ids==null)continue;
     if(ids.Length>1000000){Fail(400);return;}
     var list=json.DeserializeObject(ids) as object[];
     if(list==null){Fail(400);return;}
     foreach(object item in list){var key=item as string;if(String.IsNullOrWhiteSpace(key)||key.Length>240){Fail(400);return;}}
     cmd.Parameters.Add("@"+field,SqlDbType.NVarChar,-1).Value=json.Serialize(list);
    }
    string share=Request.Form["sharedWith"];
    if(share!=null){
     if(action!="edit"||share.Length>100000){Fail(400);return;}
     var recipients=json.DeserializeObject(share) as object[];
     if(recipients==null){Fail(400);return;}
     foreach(var recipient in recipients){string sid=recipient as string;if(String.IsNullOrEmpty(sid)||sid.Length>184){Fail(400);return;}}
     cmd.Parameters.Add("@sharedWith",SqlDbType.NVarChar,-1).Value=json.Serialize(recipients);
    }
    if(Request.Form["groupName"]!=null){
     string name=Request.Form["groupName"].Trim();
     string members=gantt=="custom"?Request.Form["ganttProjects"]:calendar=="custom"?Request.Form["calendarProjects"]:planner=="custom"?plannerProjects:null;
     if(name.Length==0||name.Length>80||members==null||json.Deserialize<string[]>(members).Length==0){Fail(400);return;}
     cmd.Parameters.Add("@groupName",SqlDbType.NVarChar,80).Value=name;
    }
    if(planner!=null)cmd.Parameters.Add("@planner",SqlDbType.VarChar,8).Value=planner;
    if(gantt!=null)cmd.Parameters.Add("@gantt",SqlDbType.VarChar,8).Value=gantt;
    if(calendar!=null)cmd.Parameters.Add("@calendar",SqlDbType.VarChar,8).Value=calendar;
    cmd.Parameters.Add("@import",SqlDbType.Bit).Value=Request.Form["import"]=="1";
   }
   db.Open();
   var prefs=new Dictionary<string,object>();
   using(var r=cmd.ExecuteReader()){
    if(r.Read()){
     string[] names={"gantt","calendar","projects","planner","plannerProjects","ganttProjects","calendarProjects"};
     for(int i=0;i<names.Length;i++){
      if(i==0||i==1||i==3)prefs[names[i]]=r.IsDBNull(i)?null:r.GetString(i);
      else prefs[names[i]]=r.IsDBNull(i)?new string[0]:json.Deserialize<string[]>(r.GetString(i));
     }
    }
   }
   cmd.Parameters.Clear();cmd.CommandText="dbo.CountyScheduleGroups";
   cmd.Parameters.Add("@sid",SqlDbType.NVarChar,184).Value=PlannerAccess.Sid(actor);
   var groups=new List<object>();
   using(var rows=cmd.ExecuteReader())while(rows.Read())groups.Add(new {name=rows.GetString(0),projects=json.Deserialize<string[]>(rows.GetString(1)),revision=rows.GetString(2),sharedWith=json.Deserialize<string[]>(rows.GetString(3))});
   prefs["groups"]=groups;
   cmd.CommandText="dbo.CountySharedGroups";
   var shared=new List<object>();
   using(var rows=cmd.ExecuteReader())while(rows.Read())shared.Add(new {name=rows.GetString(0),projects=json.Deserialize<string[]>(rows.GetString(1)),ownerSid=rows.GetString(2),owner=rows.GetString(3)});
   prefs["sharedGroups"]=shared;
   cmd.CommandText="dbo.CountyGroupUsers";
   var users=new List<object>();
   using(var rows=cmd.ExecuteReader())while(rows.Read())users.Add(new {sid=rows.GetString(0),name=rows.GetString(1)});
   prefs["groupUsers"]=users;
   Response.Write(json.Serialize(prefs));
  }
 }catch(ArgumentException){Fail(400);}catch(SqlException ex){Fail(ex.Number==50427?422:ex.Number==50424?412:ex.Number==50420||ex.Number==2601||ex.Number==2627?409:503);}
}
</script>

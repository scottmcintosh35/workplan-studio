<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<%@ Import Namespace="System.Web.Script.Serialization" %>
<script runat="server">
void Fail(int code){Response.StatusCode=code;Response.TrySkipIisCustomErrors=true;}
void Page_Load(object sender,EventArgs e){
 Response.ContentType="application/json";Response.Cache.SetNoStore();
 var actor=Context.User;
 if(PlannerAccess.Resolve(actor)==""){Fail(403);return;}
 bool write=Request.HttpMethod=="POST";
 if(!write&&Request.HttpMethod!="GET"){Fail(405);return;}
 if(write&&Request.Headers["X-Meridian"]!="meeting"){Fail(403);return;}
 var args=write?Request.Unvalidated.Form:Request.Unvalidated.QueryString;
 string sid=PlannerAccess.Sid(actor),owner=args["owner"],name=args["name"];Guid workspace;
 if(String.IsNullOrWhiteSpace(owner))owner=sid;
 if(owner.Length>184||String.IsNullOrWhiteSpace(name)||name.Length>80||!Guid.TryParse(args["workspace"],out workspace)){Fail(400);return;}
 var json=new JavaScriptSerializer(){MaxJsonLength=4000000};
 try{using(var db=new SqlConnection(PlannerAccess.Connection))
 using(var cmd=new SqlCommand("dbo.CountyMeetingReview",db)){
  cmd.CommandType=CommandType.StoredProcedure;
  cmd.Parameters.Add("@reader",SqlDbType.NVarChar,184).Value=sid;
  cmd.Parameters.Add("@owner",SqlDbType.NVarChar,184).Value=owner;
  cmd.Parameters.Add("@name",SqlDbType.NVarChar,80).Value=name;
  cmd.Parameters.Add("@workspace",SqlDbType.UniqueIdentifier).Value=workspace;
  if(write){
   string snapshot=args["snapshot"],revision=args["groupRevision"];Guid token;
   if(snapshot==null||snapshot.Length>4000000||!(json.DeserializeObject(snapshot) is object[])||revision==null||revision.Length!=16){Fail(400);return;}
   cmd.Parameters.Add("@snapshot",SqlDbType.NVarChar,-1).Value=snapshot;
   cmd.Parameters.Add("@groupRevision",SqlDbType.VarChar,16).Value=revision;
   if(!String.IsNullOrEmpty(args["expected"])){
    if(!Guid.TryParse(args["expected"],out token)){Fail(400);return;}
    cmd.Parameters.Add("@expected",SqlDbType.UniqueIdentifier).Value=token;
   }
  }
  db.Open();using(var r=cmd.ExecuteReader()){r.Read();
   Response.Write(json.Serialize(new {members=json.Deserialize<string[]>(r.GetString(0)),revision=r.GetString(1),previous=r.IsDBNull(2)?null:json.DeserializeObject(r.GetString(2)),reviewed=r.IsDBNull(3)?null:DateTime.SpecifyKind(r.GetDateTime(3),DateTimeKind.Utc).ToString("o"),token=r.IsDBNull(4)?null:r.GetGuid(4).ToString()}));
  }
 }}catch(ArgumentException){Fail(400);}catch(SqlException ex){Fail(ex.Number==50431?403:ex.Number==50432?409:503);}
}
</script>

<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<%@ Import Namespace="System.IO" %>
<%@ Import Namespace="System.IO.Compression" %>
<%@ Import Namespace="System.Security.Cryptography" %>
<%@ Import Namespace="System.Text" %>
<%@ Import Namespace="System.Collections.Generic" %>
<%@ Import Namespace="System.Web.Script.Serialization" %>
<script runat="server">
void Fail(int code){Response.StatusCode=code;Response.TrySkipIisCustomErrors=true;}
void Page_Load(object sender,EventArgs e){
 Response.Cache.SetCacheability(HttpCacheability.NoCache);
 var user=Context.User;
 string role=PlannerAccess.Resolve(user);bool edit=PlannerAccess.CanEdit(role);
 if(role==""){Fail(403);return;}
 bool open=Request.HttpMethod=="POST";int project=0;
 if(open){if(!edit||Request.Headers["X-Meridian"]!="archive"){Fail(403);return;}}
 else if(Request.HttpMethod!="GET"||!int.TryParse(Request.QueryString["project"],out project)||project<1){Fail(400);return;}
 byte[] key;string data=null;var refs=new Dictionary<string,string>();
 using(var db=new SqlConnection(PlannerAccess.Connection)){
   try{db.Open();using(var cmd=new SqlCommand("dbo.MeridianArchiveSource",db)){cmd.CommandType=CommandType.StoredProcedure;cmd.Parameters.Add("@project",SqlDbType.Int).Value=project;
     using(var r=cmd.ExecuteReader()){if(!r.Read()){Fail(503);return;}key=(byte[])r[0];if(!open){r.NextResult();if(!r.Read()){Fail(404);return;}data=r.GetString(0);var schema=new JavaScriptSerializer(){MaxJsonLength=8000000};var obj=schema.Deserialize<Dictionary<string,object>>(data);object k;string target=obj.TryGetValue("key",out k)?Convert.ToString(k):"original-"+(project-1);if(target!=Request.QueryString["key"]){Fail(409);return;}r.NextResult();while(r.Read())refs[r[0].ToString()]=r.GetString(1);}}}}
   catch(SqlException){Fail(503);return;}
 }
 using(var mac=new HMACSHA256(key)){
   if(open){
     if(Request.ContentLength<=32||Request.ContentLength>4000000){Fail(400);return;}
     using(var buffer=new MemoryStream()){Request.InputStream.CopyTo(buffer);var bytes=buffer.ToArray();
       if(bytes.Length<=32||bytes.Length>4000000){Fail(400);return;}
       var expected=mac.ComputeHash(bytes,32,bytes.Length-32);int diff=0;for(int i=0;i<32;i++)diff|=expected[i]^bytes[i];if(diff!=0){Fail(400);return;}
       using(var compressed=new MemoryStream(bytes,32,bytes.Length-32))using(var gz=new GZipStream(compressed,CompressionMode.Decompress))using(var reader=new StreamReader(gz,Encoding.UTF8)){
         Response.ContentType="application/json";Response.Write(reader.ReadToEnd());}
     }return;
   }
   var serializer=new JavaScriptSerializer();serializer.MaxJsonLength=8000000;
   var json="{\"version\":1,\"source\":"+project+",\"references\":"+serializer.Serialize(refs)+",\"project\":"+data+"}";
   using(var buffer=new MemoryStream()){using(var gz=new GZipStream(buffer,CompressionMode.Compress,true)){var raw=Encoding.UTF8.GetBytes(json);gz.Write(raw,0,raw.Length);}
     var bytes=buffer.ToArray();if(bytes.Length+32>4000000){Fail(413);return;}
     Response.ContentType="application/octet-stream";Response.AddHeader("Content-Disposition","attachment; filename=Project.meridian");Response.BinaryWrite(mac.ComputeHash(bytes));Response.BinaryWrite(bytes);}
 }
}
</script>

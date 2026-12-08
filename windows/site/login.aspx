<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<script runat="server">
// Sign in, or create the first administrator when the site has no accounts yet.
string E(object v){return LocalPages.E(v);}
void View(bool setup,string message="",int status=200,string username=""){
 string fields=setup
  ?LocalPages.Field("username","Username","text",username,true,"username",64)+LocalPages.Field("full","Full name","text","",true,"name",160)+LocalPages.Field("email","Email (optional)","email","",false,"email",254)
   +LocalPages.Field("password","Password","password","",true,"new-password",128)+LocalPages.Field("confirm","Confirm password","password","",true,"new-password",128)
   +"<p><small>Use 12 to 128 characters. A passphrase of several words works well.</small></p>"
  :LocalPages.Field("username","Username","text",username,true,"username",64)+LocalPages.Field("password","Password","password","",true,"current-password",128);
 string body=(setup?"<p>No accounts exist yet. Create the first administrator for this site.</p>":"")
  +"<div class='login-alert'"+(message==""?"":" role=alert")+">"+E(message)+"</div>"
  +"<form method=post action='/login.aspx'>"+fields+"<button>"+(setup?"Create administrator":"Sign in")+"</button></form>";
 LocalPages.Render(Context,setup?"Create administrator account":"Sign in",body,true,"",false,status);
}
void Page_Load(object sender,EventArgs e){
 Response.AddHeader("Cache-Control","no-store");
 bool post=Request.HttpMethod=="POST";
 if(!post&&Request.HttpMethod!="GET"){Response.StatusCode=405;return;}
 string address=LocalAuth.Address(Request);
 try{using(var db=new SqlConnection(PlannerAccess.Connection)){db.Open();
  bool setup;using(var cmd=LocalAuth.Proc(db,"dbo.LocalSetupNeeded"))setup=Convert.ToInt32(cmd.ExecuteScalar())==1;
  if(!post){
   if(!setup&&LocalAuth.Current(Context)!=null){Response.Redirect("/",false);return;}
   View(setup);return;
  }
  if(LocalAuth.Throttled(Request)){Response.AddHeader("Retry-After","60");View(setup,"Too many sign-in attempts from this network. Wait a minute and try again.",429);return;}
  string name=(Request.Form["username"]??"").Trim(),pw=Request.Form["password"]??"";
  if(setup){
   string full=(Request.Form["full"]??"").Trim(),email=(Request.Form["email"]??"").Trim();
   if(!LocalPages.Profile(name,full,email)||!LocalAuth.ValidPassword(pw)||pw!=Request.Form["confirm"]){
    View(true,"Check the username (letters, digits, . _ -), name, email and matching passwords of 12 to 128 characters.",400,name);return;}
   using(var cmd=LocalAuth.Proc(db,"dbo.LocalCreateFirstAdmin")){
    cmd.Parameters.AddWithValue("@username",name);cmd.Parameters.AddWithValue("@full",full);cmd.Parameters.AddWithValue("@email",email);
    cmd.Parameters.AddWithValue("@hash",LocalAuth.Hash(pw));cmd.Parameters.AddWithValue("@address",address);
    try{cmd.ExecuteNonQuery();}catch(SqlException ex){if(ex.Number!=50601)throw;}
   }
   View(false,"",200,name);return;
  }
  Guid id=Guid.Empty;string hash=null;bool enabled=false,mustChange=false,locked=false;
  if(name.Length>0&&name.Length<=64)
   using(var cmd=LocalAuth.Proc(db,"dbo.LocalSignInLookup")){cmd.Parameters.AddWithValue("@username",name);
    using(var r=cmd.ExecuteReader())if(r.Read()){id=r.GetGuid(0);hash=r.GetString(1);enabled=r.GetBoolean(2);mustChange=r.GetBoolean(3);locked=r.GetInt32(4)==1;}}
  bool eligible=hash!=null&&enabled&&!locked;
  // Always run one full password check so unknown, disabled and locked accounts cannot be told apart by timing.
  bool verified=LocalAuth.Verify(eligible?hash:LocalAuth.Decoy,pw);
  if(!eligible||!verified){
   using(var cmd=LocalAuth.Proc(db,"dbo.LocalSignInFailed")){
    cmd.Parameters.AddWithValue("@id",hash!=null?(object)id:DBNull.Value);cmd.Parameters.AddWithValue("@username",name.Length>64?name.Substring(0,64):name);cmd.Parameters.AddWithValue("@address",address);cmd.ExecuteNonQuery();}
   View(false,"Sign-in failed. Check your username and password, or try again later.",401,name);return;
  }
  string token=LocalAuth.NewToken();
  using(var cmd=LocalAuth.Proc(db,"dbo.LocalSignInSucceeded")){
   cmd.Parameters.AddWithValue("@id",id);cmd.Parameters.Add("@token",SqlDbType.Binary,32).Value=LocalAuth.TokenHash(token);
   cmd.Parameters.AddWithValue("@hours",LocalAuth.SessionHours);cmd.Parameters.AddWithValue("@address",address);cmd.ExecuteNonQuery();}
  var old=Request.Cookies[LocalAuth.Cookie];
  if(old!=null&&old.Value.Length==64)using(var cmd=LocalAuth.Proc(db,"dbo.LocalSignOut")){cmd.Parameters.Add("@token",SqlDbType.Binary,32).Value=LocalAuth.TokenHash(old.Value);cmd.Parameters.AddWithValue("@address",address);cmd.ExecuteNonQuery();}
  LocalAuth.SetCookie(Context,token);
  Response.Redirect(mustChange?"/account.aspx?change=1":"/",false);
 }}catch(SqlException){Response.Clear();View(false,"The account database is unavailable. Contact your administrator.",503);}
}
</script>

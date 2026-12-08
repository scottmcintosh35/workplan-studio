<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<script runat="server">
// My account: details, change password and sign out.
string E(object v){return LocalPages.E(v);}
void View(LocalUser u,string message="",bool ok=false,int status=200){
 bool change=u.MustChange||Request.QueryString["change"]=="1";
 string note=message==""?"":"<p class='"+(ok?"success":"error")+"' role="+(ok?"status":"alert")+">"+E(message)+"</p>";
 string body=note
  +(u.MustChange?"<p class=error role=alert>Choose a new password to finish signing in. Your administrator set a temporary one.</p>":"")
  +"<section class=surface><h2>Signed in as</h2><p><b>"+E(u.FullName)+"</b> ("+E(u.Name)+")<br>Role: <span class='badge info'>"+E(u.Role)+"</span>"+(u.Email!=""?"<br>Email: "+E(u.Email):"")+"</p>"
  +"<form method=post action='/account.aspx?op=signout'><button type=submit>Sign out</button></form></section>"
  +"<section class=surface id=password><h2>Change my password</h2><form method=post action='/account.aspx?op=password'>"
  +LocalPages.Field("old","Current password","password","",true,"current-password",128)
  +LocalPages.Field("password","New password","password","",true,"new-password",128)
  +LocalPages.Field("confirm","Confirm new password","password","",true,"new-password",128)
  +"<p><small>Use 12 to 128 characters. Changing your password signs you out everywhere else.</small></p><button>Change password</button></form></section>";
 LocalPages.Render(Context,change&&u.MustChange?"Change your password":"My account",body,false,"/account.aspx",u.Role=="Administrator",status);
}
void Page_Load(object sender,EventArgs e){
 var u=LocalAuth.Current(Context);if(u==null){Response.Redirect("/login.aspx",false);return;}
 string op=Request.QueryString["op"]??"";
 if(Request.HttpMethod=="GET"){View(u);return;}
 if(Request.HttpMethod!="POST"){Response.StatusCode=405;return;}
 string address=LocalAuth.Address(Request);var cookie=Request.Cookies[LocalAuth.Cookie];
 try{using(var db=new SqlConnection(PlannerAccess.Connection)){db.Open();
  if(op=="signout"){
   using(var cmd=LocalAuth.Proc(db,"dbo.LocalSignOut")){cmd.Parameters.Add("@token",SqlDbType.Binary,32).Value=LocalAuth.TokenHash(cookie.Value);cmd.Parameters.AddWithValue("@address",address);cmd.ExecuteNonQuery();}
   LocalAuth.ClearCookie(Context);
   // The workspace signs out with fetch and then opens the sign-in page itself.
   if(Request.Headers["X-Meridian"]=="signout"){Response.StatusCode=204;return;}
   Response.Redirect("/login.aspx",false);return;
  }
  if(op!="password"){Response.StatusCode=400;return;}
  string old=Request.Form["old"]??"",pw=Request.Form["password"]??"";
  if(!LocalAuth.ValidPassword(pw)||pw!=Request.Form["confirm"]||pw==old){View(u,"Choose a new password of 12 to 128 characters, different from the current one, and type it the same way twice.",false,400);return;}
  string hash;using(var cmd=LocalAuth.Proc(db,"dbo.LocalPasswordHash")){cmd.Parameters.AddWithValue("@id",u.Id);hash=cmd.ExecuteScalar() as string;}
  if(!LocalAuth.Verify(hash,old)){View(u,"Your current password was incorrect.",false,403);return;}
  using(var cmd=LocalAuth.Proc(db,"dbo.LocalChangePassword")){
   cmd.Parameters.AddWithValue("@id",u.Id);cmd.Parameters.AddWithValue("@hash",LocalAuth.Hash(pw));
   cmd.Parameters.Add("@token",SqlDbType.Binary,32).Value=LocalAuth.TokenHash(cookie.Value);cmd.Parameters.AddWithValue("@address",address);cmd.ExecuteNonQuery();}
  if(u.MustChange){Response.Redirect("/",false);return;}
  View(u,"Password changed. Your other sessions were signed out.",true);
 }}catch(SqlException){View(u,"The account database is unavailable. Try again shortly.",false,503);}
}
</script>
